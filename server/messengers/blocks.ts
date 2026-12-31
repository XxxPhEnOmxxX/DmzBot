// Who is not written to (spec, section 11): by their own request, which stops what bots start, or by an admin, which stops
// both ways. An admin's is of one channel; their own holds as far as `reachOf`. Both are of every bot there, and outlive the
// contact. What a request is, the server decides by a few exact phrases: no model reads it.
import type { MessengerChannel } from "../identity/messengers.ts";
import { refsWith } from "./contact-refs.ts";
import type { MessengerDb } from "./db.ts";
import type { ReceivedMessage } from "./intake.ts";
import { numberOf } from "./phone.ts";
import { openSender } from "./sender.ts";

export type Why = "asked" | "admin";
/** What someone said themselves about being written to. */
export type Wish = "asked" | "returned";
/** `asked`: when they last asked for no more; null: they did not. `byPhone`: the admin blocked another contact with their
 * phone, and the service does not say whether they are the same. */
export interface Standing { asked: number | null; admin: boolean; byPhone?: true }

/** In any language of the server: nobody knows the one of someone outside. A word that is also an ordinary answer, such as
 * "sair" or "cancelar", is not here. */
const STOP: ReadonlySet<string> = new Set([
  "parar", "pare", "descadastrar", "parar mensagens", "parar de receber mensagens", "nao quero receber mensagens", "nao quero mais receber mensagens", "nao quero receber mais mensagens",
  "pare de me mandar mensagens", "pare de me enviar mensagens", "nao me mande mais mensagens", "nao me envie mais mensagens",
  "stop", "unsubscribe", "stop messages", "stop messaging me", "stop sending me messages", "do not message me", "don't message me", "no more messages",
]);
const RETURN: ReadonlySet<string> = new Set(["voltar", "start"]);

/** How long writing again after a "stop" lets a person answer. */
export const CONSENT_MS = 86_400_000;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/^[\s"“”'*]+|[\s"“”'*.!]+$/gu, "");
export const asksToStop = (text: string): boolean => STOP.has(plain(text));
export const asksToReturn = (text: string): boolean => RETURN.has(plain(text));

/** Only what they typed: words that came forwarded, with a file or from a button may be someone else's. */
export function wishOf({ text, forwarded, media, choice }: Pick<ReceivedMessage, "text" | "forwarded" | "media" | "choice">): "stop" | "return" | null {
  if (text === undefined || forwarded || media?.length || choice !== undefined) return null;
  return asksToStop(text) ? "stop" : asksToReturn(text) ? "return" : null;
}

/** Until where a "stop" said on a channel holds (2026-12-27-97, U3): the channels of the organization on the same service,
 * or those a person has of their own on it. A channel made later is among them. `service`: what its connection says it
 * reaches, where another kind reaches it too (driver.ts). */
export const reachOf = ({ kind, owner }: Pick<MessengerChannel, "kind" | "owner">, service: string = kind): string => (owner === null ? `org/${service}` : `own/${owner}/${service}`);

/** `reach`: `reachOf` the channel; throws when there is no such channel. */
export function createBlocks(store: Pick<MessengerDb, "db" | "open" | "refOf">, reach: (channel: string) => string) {
  const { db } = store;
  /** What a contact is known by: the service's id and, where it tells one, the phone. The id is another where the service
   * hides it from each account, and may change. */
  const marksOf = (ref: string, phone?: string): string[] => {
    const digits = phone === undefined ? "" : numberOf(phone);
    return digits ? [ref, store.refOf("phone", digits)] : [ref];
  };
  interface Known { marks: string[]; passing: boolean }
  function known(channel: string, contact: string): Known | null {
    const row = db.prepare("SELECT ref, sealed FROM contacts WHERE id = ? AND channel = ?").get(contact, channel);
    if (!row) return null;
    const sender = openSender(store, "contact", contact, row.sealed as Uint8Array);
    return { marks: marksOf(String(row.ref), sender?.phone), passing: sender?.passing === true };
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
  const isBlocked = (channel: string, ref: string | undefined): boolean =>
    ref !== undefined && db.prepare("SELECT 1 FROM blocks WHERE channel = ? AND ref = ? AND why = 'admin'").get(channel, ref) !== undefined;
  /** Whether it was not there of who they are, the first of `marks`. */
  function blockAll(channel: string, marks: readonly string[], by: string | null, at: number): boolean {
    const keep = db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES (?, ?, 'admin', ?, ?) ON CONFLICT DO NOTHING");
    return marks.map((one) => keep.run(channel, one, by, at).changes > 0)[0]!;
  }
  /** Registered by hand, and not yet told of by the service: known by the phone alone. */
  const registered = (channel: string, ref: string): boolean =>
    db.prepare("SELECT 1 FROM contacts k JOIN provisional p ON p.contact = k.id WHERE k.channel = ? AND k.ref = ?").get(channel, ref) !== undefined;
  const listeners: ((wish: Wish, channel: string, contact: string | null) => void)[] = [];
  /** A listener that fails leaves the wish as it was kept. */
  const tell = (wish: Wish, channel: string, contact: string | null): void => {
    for (const listener of listeners) {
      try { listener(wish, channel, contact); } catch (error) { console.error(`messengers: a wish was not heard (${error instanceof Error ? error.name : "unknown"})`); }
    }
  };
  /** Security: of who the service does not name, an admin's block is found by the phone too, or whoever is blocked would
   * pass for somebody new: so also of who was registered by their phone. One it names is told by that alone, since the
   * phone may have been another person's. */
  const standingOf = (channel: string, { marks: [ref, phone], marks, passing }: Known): Standing => {
    const asked = askedAt(channel, marks);
    if (isBlocked(channel, ref)) return { asked, admin: true };
    return (passing || registered(channel, ref!)) && isBlocked(channel, phone) ? { asked, admin: true, byPhone: true } : { asked, admin: false };
  };

  /** When the last thing they wrote was received, on the clock a "stop" is kept by. */
  const lastWrote = (contact: string): number | null =>
    db.prepare("SELECT max(i.received_at) AS at FROM inbox i JOIN conversations v ON v.id = i.conversation WHERE v.contact = ?").get(contact)!.at as number | null;

  return {
    /** Told each time someone asks for no more, and each time they take it back, however they did. */
    onWish(listener: (wish: Wish, channel: string, contact: string | null) => void): void { listeners.push(listener); },

    /** What keeps a person at the keyboard from writing to them (spec 2026-12-27-97, section 6): an admin's block, or their
     * own "stop" unless they wrote after it, and then for a day from their last message. */
    keptFromPeople(channel: string, contact: string, now = Date.now()): "blocked" | "asked" | null {
      const who = known(channel, contact), { asked, admin } = who ? standingOf(channel, who) : { asked: null, admin: false };
      if (admin) return "blocked";
      if (asked === null) return null;
      const wrote = lastWrote(contact);
      return wrote !== null && wrote > asked && now - wrote <= CONSENT_MS ? null : "asked";
    },

    standing(channel: string, contact: string): Standing {
      const who = known(channel, contact);
      return who ? standingOf(channel, who) : { asked: null, admin: false };
    },

    /** The same of someone who may have no contact there. `ref`: of their id, in the space of the channel. */
    about: (channel: string, ref: string, phone?: string, passing = false): Standing => standingOf(channel, { marks: marksOf(ref, phone), passing }),

    /** Whether it was not there. Asked again, it counts from the last time: what was written before that does not leave. */
    block(channel: string, contact: string, why: Why, by: string | null, at = Date.now()): boolean {
      const marks = known(channel, contact)?.marks;
      if (!marks) return false;
      if (why === "admin") return blockAll(channel, marks, by, at);
      const had = askedAt(channel, marks);
      mark(channel, marks, at);
      if (had === null) tell("asked", channel, contact);
      return had === null;
    },

    /** Whether it was there. Security: of who asked for no more, only what they are known by now is lifted. The phone may
     * be another person's today, and that one does not bring back whoever asked. */
    unblock(channel: string, contact: string, why: Why): boolean {
      const marks = known(channel, contact)?.marks;
      if (!marks) return false;
      if (why === "admin") {
        // Left on an id of before, it would come back when they join again.
        const every = [...marks, ...refsWith(db, channel, marks[0]!)];
        return db.prepare(`DELETE FROM blocks WHERE channel = ? AND why = 'admin' AND ref IN (${every.map(() => "?").join()})`).run(channel, ...every).changes > 0;
      }
      const lifted = lift(channel, marks);
      if (lifted) tell("returned", channel, contact);
      return lifted;
    },

    /** They take back "stop" themselves, on the web, by the account they are linked by. Whether it was there. */
    back(channel: string, ref: string, phone?: string): boolean {
      const lifted = lift(channel, marksOf(ref, phone));
      if (lifted) tell("returned", channel, (db.prepare("SELECT id FROM contacts WHERE channel = ? AND ref = ?").get(channel, ref)?.id as string | undefined) ?? null);
      return lifted;
    },

    /** They wrote, and the service may say more of them than when they asked: the phone, or a new id. */
    seen(channel: string, contact: string): void {
      const marks = known(channel, contact)?.marks;
      if (!marks) return;
      const at = askedAt(channel, marks);
      if (at !== null) mark(channel, marks, at);
      // By who they are and never by the phone, or an heir of it would be blocked for good.
      const made = db.prepare("SELECT by, at FROM blocks WHERE channel = ? AND ref = ? AND why = 'admin'").get(channel, marks[0]!);
      if (made) blockAll(channel, marks, made.by as string | null, Number(made.at));
    },
  };
}
export type Blocks = ReturnType<typeof createBlocks>;
