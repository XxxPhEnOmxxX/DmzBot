// Who is not written to (spec, section 11): by their own request, which stops what bots start, or by an admin, which stops
// both ways. An admin's is of one channel; their own holds as far as `reachOf`. Both are of every bot there, and outlive the
// contact. What a request is, the server decides by a few exact phrases: no model reads it.
import type { MessengerChannel } from "../identity/messengers.ts";
import type { MessengerDb } from "./db.ts";
import type { ReceivedMessage } from "./intake.ts";
import { openSender } from "./sender.ts";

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

/** Until where a "stop" said on a channel holds (2026-12-27-97, U3): the channels of the organization on the same service,
 * or those a person has of their own on it. A channel made later is among them. */
export const reachOf = ({ kind, owner }: Pick<MessengerChannel, "kind" | "owner">): string => (owner === null ? `org/${kind}` : `own/${owner}/${kind}`);

/** `reach`: `reachOf` the channel; throws when there is no such channel. */
export function createBlocks(store: Pick<MessengerDb, "db" | "open" | "refOf">, reach: (channel: string) => string) {
  const { db } = store;
  /** What a contact is known by: the service's id and, where it tells one, the phone. The id is another where the service
   * hides it from each account, and may change. */
  const marksOf = (ref: string, phone?: string): string[] => {
    const digits = phone?.replace(/\D/g, "");
    return digits ? [ref, store.refOf("phone", digits)] : [ref];
  };
  function known(channel: string, contact: string): string[] | null {
    const row = db.prepare("SELECT ref, sealed FROM contacts WHERE id = ? AND channel = ?").get(contact, channel);
    return row ? marksOf(String(row.ref), openSender(store, "contact", contact, row.sealed as Uint8Array)?.phone) : null;
  }

  /** From before "stop" held beyond its channel, it is known by the channel. */
  const scopes = (channel: string) => [reach(channel), `channel/${channel}`] as const;
  const askedAt = (channel: string, marks: readonly string[]): number | null =>
    (db.prepare(`SELECT max(at) AS at FROM stops WHERE scope IN (?, ?) AND ref IN (${marks.map(() => "?").join()})`).get(...scopes(channel), ...marks)!.at as number | null);
  function mark(channel: string, marks: readonly string[], at: number): void {
    const keep = db.prepare("INSERT INTO stops (scope, ref, at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET at = max(at, excluded.at)");
    for (const one of marks) keep.run(reach(channel), one, at);
  }
  const lift = (channel: string, marks: readonly string[]): boolean =>
    db.prepare(`DELETE FROM stops WHERE scope IN (?, ?) AND ref IN (${marks.map(() => "?").join()})`).run(...scopes(channel), ...marks).changes > 0;
  const standingOf = (channel: string, marks: readonly string[]): Standing => ({
    asked: askedAt(channel, marks), admin: db.prepare("SELECT 1 FROM blocks WHERE channel = ? AND ref = ? AND why = 'admin'").get(channel, marks[0]!) !== undefined,
  });

  return {
    standing(channel: string, contact: string): Standing {
      const marks = known(channel, contact);
      return marks ? standingOf(channel, marks) : { asked: null, admin: false };
    },

    /** The same of someone who may have no contact there. `ref`: of their id, in the space of the channel. */
    about: (channel: string, ref: string, phone?: string): Standing => standingOf(channel, marksOf(ref, phone)),

    /** Whether it was not there. Asked again, it counts from the last time: what was written before that does not leave. */
    block(channel: string, contact: string, why: Why, by: string | null, at = Date.now()): boolean {
      const marks = known(channel, contact);
      if (!marks) return false;
      if (why === "admin") return db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES (?, ?, 'admin', ?, ?) ON CONFLICT DO NOTHING").run(channel, marks[0]!, by, at).changes > 0;
      const had = askedAt(channel, marks);
      mark(channel, marks, at);
      return had === null;
    },

    /** Whether it was there. Security: of who asked for no more, only what they are known by now is lifted. The phone may
     * be another person's today, and that one does not bring back whoever asked. */
    unblock(channel: string, contact: string, why: Why): boolean {
      const marks = known(channel, contact);
      if (!marks) return false;
      if (why === "admin") return db.prepare("DELETE FROM blocks WHERE channel = ? AND ref = ? AND why = 'admin'").run(channel, marks[0]!).changes > 0;
      return lift(channel, marks);
    },

    /** They take back "stop" themselves, on the web, by the account they are linked by. Whether it was there. */
    back: (channel: string, ref: string, phone?: string): boolean => lift(channel, marksOf(ref, phone)),

    /** They wrote, and the service may say more of them than when they asked: the phone, or a new id. */
    seen(channel: string, contact: string): void {
      const marks = known(channel, contact), at = marks && askedAt(channel, marks);
      if (at !== null) mark(channel, marks!, at);
    },
  };
}
export type Blocks = ReturnType<typeof createBlocks>;
