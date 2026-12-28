// Who is not written to on a channel (spec, section 11): by their own request, which stops what bots start, or by an
// admin, which stops both ways. One list for each channel, for every bot of it. What a request is, the server decides by
// a few exact phrases: no model reads it.
import type { MessengerDb } from "./db.ts";
import type { ReceivedMessage } from "./intake.ts";

export type Why = "asked" | "admin";
/** `asked`: when they last asked for no more; null: they did not. */
export interface Standing { asked: number | null; admin: boolean }

/** In any language of the server: nobody knows the one of someone outside. A word that is also an ordinary answer, such as
 * "sair" or "cancelar", is not here. */
const STOP: ReadonlySet<string> = new Set([
  "parar", "pare", "descadastrar", "parar mensagens", "parar de receber mensagens", "nao quero receber mensagens", "nao quero mais receber mensagens", "nao quero receber mais mensagens",
  "pare de me mandar mensagens", "pare de me enviar mensagens", "nao me mande mais mensagens", "nao me envie mais mensagens",
  "stop", "unsubscribe", "stop messages", "stop messaging me", "stop sending me messages", "do not message me", "don't message me", "no more messages",
]);
const RETURN: ReadonlySet<string> = new Set(["voltar", "start"]);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/^[\s"“”'*]+|[\s"“”'*.!]+$/gu, "");
export const asksToStop = (text: string): boolean => STOP.has(plain(text));
export const asksToReturn = (text: string): boolean => RETURN.has(plain(text));

/** Only what they typed: words that came forwarded, with a file or from a button may be someone else's. */
export function wishOf({ text, forwarded, media, choice }: Pick<ReceivedMessage, "text" | "forwarded" | "media" | "choice">): "stop" | "return" | null {
  if (text === undefined || forwarded || media?.length || choice !== undefined) return null;
  return asksToStop(text) ? "stop" : asksToReturn(text) ? "return" : null;
}

export function createBlocks({ db }: Pick<MessengerDb, "db">) {
  const refOf = (channel: string, contact: string) => db.prepare("SELECT ref FROM contacts WHERE id = ? AND channel = ?").get(contact, channel)?.ref as string | undefined;

  return {
    standing(channel: string, contact: string): Standing {
      const rows = db.prepare("SELECT b.why, b.at FROM blocks b JOIN contacts k ON k.channel = b.channel AND k.ref = b.ref WHERE k.id = ? AND k.channel = ?").all(contact, channel);
      return { asked: (rows.find(({ why }) => why === "asked")?.at as number | undefined) ?? null, admin: rows.some(({ why }) => why === "admin") };
    },

    /** Whether it was not there. Asked again, it counts from the last time: what was written before that does not leave. */
    block(channel: string, contact: string, why: Why, by: string | null, at = Date.now()): boolean {
      const ref = refOf(channel, contact);
      if (ref === undefined) return false;
      const made = db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING").run(channel, ref, why, by, at).changes > 0;
      if (!made && why === "asked") db.prepare("UPDATE blocks SET at = max(at, ?) WHERE channel = ? AND ref = ? AND why = 'asked'").run(at, channel, ref);
      return made;
    },

    /** Whether it was there. */
    unblock(channel: string, contact: string, why: Why): boolean {
      const ref = refOf(channel, contact);
      return ref !== undefined && db.prepare("DELETE FROM blocks WHERE channel = ? AND ref = ? AND why = ?").run(channel, ref, why).changes > 0;
    },
  };
}
export type Blocks = ReturnType<typeof createBlocks>;
