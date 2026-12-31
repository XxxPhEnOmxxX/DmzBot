// What the official API of WhatsApp says happened, in the words of the core. It reads any shape and never throws: what it
// does not understand must not hold up what came with it.
import type { Incoming, IncomingMedia, MediaKind, Sender } from "../driver.ts";

/** What became of a message sent. `id`: its `Outgoing.id`, which goes with it. `code`: the service's own. */
export interface Settled { is: "sent" | "delivered" | "failed"; message: string; id?: string; code?: number; /** Who it went to, by the id of the service, where the notice says. */ user?: string }
export interface News {
  incoming: Incoming[];
  settled: Settled[];
  /** The types of what could not be taken in. Security: each is one of ours, for it goes to the log. */
  unread: string[];
}

/** The service offers what it could not deliver for seven days: what is older is someone else repeating an old call. */
const OLDEST_MS = 8 * 24 * 60 * 60_000;
/** Security: whoever is written to, and the file asked for, by what the service said: neither may be more than an id. */
export const USER = /^[A-Za-z0-9][\w.-]{0,199}$/;
export const FILE = /^\d{1,40}$/;
const FILES: Readonly<Record<string, MediaKind>> = { image: "image", document: "document", video: "document", audio: "audio" };
const NOT_READ: Readonly<Record<string, "sticker" | "location" | "contact">> = { sticker: "sticker", location: "location", contacts: "contact" };
const TYPES = ["text", "image", "document", "video", "audio", "interactive", "reaction", "revoke", "system", "sticker", "location", "contacts", "order", "edit", "button", "unsupported"];
const RENAMED = ["user_changed_number", "user_changed_user_id"];
const BECAME: Readonly<Record<string, Settled["is"]>> = { sent: "sent", delivered: "delivered", read: "delivered", failed: "failed" };

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {});
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fields) : []);
const words = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const matching = (value: unknown, shape: RegExp): string | undefined => { const text = words(value); return text !== undefined && shape.test(text) ? text : undefined; };
const own = <T>(table: Readonly<Record<string, T>>, key: string | undefined): T | undefined => (key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined);
const phoneOf = (value: unknown): { phone?: string } => { const digits = matching(value, /^\d{5,20}$/); return digits ? { phone: `+${digits}` } : {}; };
/** Null when it is too old. What is not a time, or is still to come, is of now: ahead of it, the window would be longer. */
function timeOf(value: unknown, now: number): number | null {
  const at = Number(matching(value, /^\d{1,12}$/) ?? Number.NaN) * 1000;
  return Number.isNaN(at) || at > now ? now : now - at > OLDEST_MS ? null : at;
}

/** What it says, apart from who and when. */
function saidIn(message: Fields, type: string | undefined): object {
  const context = fields(message.context), forwarded = context.forwarded === true || context.frequently_forwarded === true, replyTo = words(context.id);
  const said = { is: "message", forwarded, mentioned: false, ownNumber: false, ...(replyTo ? { replyTo } : {}) }, inside = fields(type === undefined ? undefined : message[type]);
  if (type === "text") {
    const text = words(inside.body);
    if (text !== undefined) return { ...said, text };
  }
  const kind = own(FILES, type);
  if (kind) {
    const ref = matching(inside.id, FILE), text = words(inside.caption), mime = words(inside.mime_type), name = words(inside.filename);
    const media: IncomingMedia[] = ref ? [{ ref, kind: kind === "audio" && inside.voice === true && !forwarded ? "voice" : kind, ...(mime ? { mime } : {}), ...(name ? { name } : {}) }] : [];
    return { ...said, ...(text ? { text } : {}), ...(media.length ? { media } : { unsupported: "other" }) };
  }
  if (type === "interactive") {
    // A choice too long for the title of a row goes whole below it.
    const row = fields(inside.list_reply), choice = inside.type === "button_reply" ? words(fields(inside.button_reply).title) : inside.type === "list_reply" ? words(row.description) ?? words(row.title) : undefined;
    if (choice !== undefined) return { ...said, choice };
  }
  return { ...said, unsupported: own(NOT_READ, type) ?? "other" };
}

function messageOf(message: Fields, names: ReadonlyMap<string, string>, now: number): Incoming | "old" | null {
  const id = words(message.id), type = words(message.type), at = timeOf(message.timestamp, now);
  if (at === null) return "old";
  if (!id) return null;
  if (type === "system") {
    const { type: what, user_id, previous_user_id, wa_id } = fields(message.system), before = matching(previous_user_id, USER), after = matching(user_id, USER);
    // Without who they were there is nobody to rename: they write as someone new.
    if (!before || !after || before === after || !RENAMED.includes(String(words(what)))) return null;
    return { is: "renamed", id, at, conversation: { id: before, kind: "direct" }, from: { id: before }, to: { id: after, ...phoneOf(wa_id) } };
  }
  const user = matching(message.from_user_id, USER);
  if (!user) return null;
  const name = names.get(user), from: Sender = { id: user, ...phoneOf(message.from), ...(name ? { name } : {}) }, envelope = { id, at, conversation: { id: user, kind: "direct" as const }, from };
  if (type === "reaction") {
    const { message_id, emoji } = fields(message.reaction), of = words(message_id);
    return of ? { is: "reaction", ...envelope, of, reaction: words(emoji) ?? null } : null;
  }
  if (type === "revoke") {
    const of = words(fields(message.revoke).original_message_id);
    return of ? { is: "delete", ...envelope, of } : null;
  }
  return { ...saidIn(message, type), ...envelope } as Incoming;
}

function settledOf(status: Fields, now: number): Settled | null {
  const is = own(BECAME, words(status.status)), message = words(status.id), id = words(status.biz_opaque_callback_data), code = fields(list(status.errors)[0]).code;
  if (!is || !message || status.recipient_type === "group" || timeOf(status.timestamp, now) === null) return null;
  const user = matching(status.recipient_user_id, USER);
  return { is, message, ...(id ? { id } : {}), ...(user ? { user } : {}), ...(is === "failed" && typeof code === "number" ? { code } : {}) };
}

/** What one call brought of the number `phoneNumberId`, each conversation in the order it was written. */
export function newsOf(body: unknown, phoneNumberId: string, now: number): News {
  const news: News = { incoming: [], settled: [], unread: [] };
  for (const { field, value } of list(fields(body).entry).flatMap(({ changes }) => list(changes))) {
    const { metadata, contacts, messages, statuses } = fields(value);
    if (field !== "messages" || fields(metadata).phone_number_id !== phoneNumberId) continue;
    const names = new Map<string, string>();
    for (const { user_id, profile } of list(contacts)) {
      const user = words(user_id), name = words(fields(profile).name);
      if (user && name) names.set(user, name);
    }
    for (const message of list(messages)) {
      if (message.group_id !== undefined) continue;
      const got = messageOf(message, names, now), type = words(message.type);
      if (got === null) news.unread.push(type !== undefined && TYPES.includes(type) ? type : "other");
      else if (got !== "old") news.incoming.push(got);
    }
    for (const status of list(statuses)) {
      const got = settledOf(status, now);
      if (got) news.settled.push(got);
    }
  }
  news.incoming.sort((a, b) => a.at - b.at);
  return news;
}
