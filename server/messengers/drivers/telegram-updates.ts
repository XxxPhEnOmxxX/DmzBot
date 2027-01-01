// What Telegram says happened, in the words of the core. It reads any shape and never throws: what it does not understand
// must not hold up what comes after.
import type { Incoming, IncomingMedia, MediaKind, Sender } from "../driver.ts";
import { fromTelegram } from "./telegram-text.ts";

/** `readsAll`: its privacy mode is off, so it gets all that is said in its groups. */
export interface Bot { id: number; username: string; readsAll?: boolean }
/** A button someone tapped, whose app shows it as loading until it is answered. */
export interface Tap {
  query: string;
  /** Of the person's app. */
  language?: string;
  /** What was chosen, and where its question is. `alone`: nobody else could answer it. */
  chosen?: { text: string; chat: number; message: number; alone: boolean };
}
export type Read =
  /** `besides`: what the same update says too, stored after it. */
  | { is: "news"; message: Incoming; besides?: Incoming[]; tap?: Tap }
  /** Nobody's word: another bot, a channel, or what the group itself tells. With `tap`, a button that chooses nothing. */
  | { is: "nothing"; tap?: Tap }
  /** Security: only its type, one of ours: it goes to the log. */
  | { is: "unreadable"; type: string };

/** What is asked for at every read, since Telegram keeps the list of the last one. */
export const UPDATE_TYPES = ["message", "edited_message", "callback_query", "my_chat_member", "chat_member"] as const;
const MOST_BYTES = 20 * 1024 * 1024;
/** What a group or the service tells by itself: written by nobody, so nobody is told that it was not understood. */
const SERVICE = /^(?:new_chat_|left_chat_|delete_chat_photo|(?:super)?group_chat_created|channel_chat_created|message_auto_delete|migrate_|pinned_message|(?:general_)?forum_topic_|video_chat_|proximity_alert|boost_added|chat_|users_shared|write_access|connected_website|giveaway_(?:created|completed)|suggested_post_|direct_message_price|paid_message_price|successful_payment|refunded_payment)/;
const NOT_READ = [
  ["sticker", "sticker"], ["location", "location"], ["venue", "location"], ["contact", "contact"], ["poll", "poll"],
  ...["dice", "game", "story", "paid_media", "checklist", "invoice", "rich_message"].map((field) => [field, "other"] as const),
] as const satisfies readonly (readonly [string, NonNullable<Extract<Incoming, { is: "message" }>["unsupported"]>])[];

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {});
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fields) : []);
const words = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const whole = (value: unknown): number | undefined => (Number.isSafeInteger(value) && value !== 0 ? value as number : undefined);
const timeOf = (value: unknown): number => { const seconds = whole(value); return seconds !== undefined && seconds > 0 && seconds < 1e11 ? seconds * 1000 : Date.now(); };

/** Null: not a place this connection knows. A channel is one that has nobody in it. */
export function placeOf(chat: unknown, bot: Bot): Incoming["conversation"] | "channel" | null {
  const { id, type, title } = fields(chat), number = whole(id), name = words(title);
  if (type === "channel") return "channel";
  if (number === undefined || (type !== "private" && type !== "group" && type !== "supergroup")) return null;
  // Another bot in the same channel starts its messages' numbers again: without its id, new ones would look repeated.
  return { id: `${bot.id}:${number}`, kind: type === "private" ? "direct" : "group", ...(type !== "private" && name ? { name } : {}) };
}
export function senderOf(from: unknown): Sender | null {
  const { id, first_name, last_name, username } = fields(from), number = whole(id);
  if (number === undefined || number < 0) return null;
  const name = [words(first_name), words(last_name)].filter(Boolean).join(" ") || words(username);
  return { id: String(number), ...(name ? { name } : {}) };
}

function fileOf(value: unknown, kind: MediaKind, mime?: string): IncomingMedia[] {
  const { file_id, file_size, mime_type, file_name } = fields(value), ref = words(file_id), bytes = whole(file_size), type = mime ?? words(mime_type), name = words(file_name);
  return ref ? [{ ref, kind, ...(bytes !== undefined && bytes > 0 ? { bytes } : {}), ...(type ? { mime: type } : {}), ...(name ? { name } : {}) }] : [];
}
function mediaOf(message: Fields): IncomingMedia[] {
  if (message.photo) {
    const size = (one: Fields) => (whole(one.width) ?? 0) * (whole(one.height) ?? 0);
    const sizes = list(message.photo).filter((one) => words(one.file_id) && (whole(one.file_size) ?? 0) <= MOST_BYTES).sort((a, b) => size(b) - size(a));
    return fileOf(sizes[0], "image", "image/jpeg");
  }
  if (message.voice) return fileOf(message.voice, "voice");
  if (message.audio) return fileOf(message.audio, "audio");
  // An animation comes as a document too: the same file once.
  return fileOf(message.animation ?? message.video ?? message.video_note ?? message.document, "document");
}

function called(text: string, entities: unknown, bot: Bot): boolean {
  const name = `@${bot.username}`.toLowerCase();
  return list(entities).some(({ type, offset, length, user }) => {
    if (type === "text_mention") return fields(user).id === bot.id;
    const said = Number.isInteger(offset) && Number.isInteger(length) ? text.slice(offset as number, (offset as number) + (length as number)).toLowerCase() : "";
    return type === "mention" ? said === name : type === "bot_command" && said.endsWith(name);
  });
}

const NOTHING: Read = { is: "nothing" };

/** The group `chat` goes on as `to`. Telegram tells it on both sides, and may tell it once more to who writes to the old one. */
export function movedNews(bot: Bot, chat: unknown, to: unknown, at: number): Incoming | null {
  const conversation = placeOf(chat, bot), id = whole(fields(chat).id), next = whole(to);
  // Every group is below zero, and everyone above it.
  if (!conversation || conversation === "channel" || conversation.kind !== "group" || id === undefined || id >= 0 || next === undefined || next >= 0 || next === id) return null;
  return { is: "moved", id: `v${next}`, to: `${bot.id}:${next}`, at, conversation, from: { id: String(bot.id) } };
}
function migrated(message: Fields, bot: Bot): Read {
  const { chat, migrate_to_chat_id: to, migrate_from_chat_id: from } = message;
  const news = to !== undefined ? movedNews(bot, chat, to, timeOf(message.date)) : movedNews(bot, { ...fields(chat), id: from }, fields(chat).id, timeOf(message.date));
  return news ? { is: "news", message: news } : NOTHING;
}

/** What a message in a group answers, as Telegram brings it along. */
function quotedOf(reply: Fields): NonNullable<Extract<Incoming, { is: "message" }>["quoted"]> | null {
  const said = words(reply.text) ?? words(reply.caption), media = mediaOf(reply), from = reply.sender_chat ? null : senderOf(reply.from);
  if (said === undefined && !media.length) return null;
  return { ...(from ? { from } : {}), ...(said === undefined ? {} : { text: fromTelegram(said, reply.text ? reply.entities : reply.caption_entities) }), ...(media.length ? { media } : {}) };
}

/** A person, never a bot of any kind: this one is told of by `stands`. */
function newcomer(user: unknown, conversation: Incoming["conversation"], id: string, at: number): Incoming | null {
  const from = fields(user).is_bot === true ? null : senderOf(user);
  return from ? { is: "joined", bot: false, id, at, conversation, from } : null;
}
function entered(message: Fields, bot: Bot): Read {
  const conversation = placeOf(message.chat, bot), id = whole(message.message_id);
  if (!conversation || conversation === "channel" || conversation.kind !== "group" || id === undefined) return NOTHING;
  const [first, ...rest] = list(message.new_chat_members).flatMap((user) => newcomer(user, conversation, `n${id}:${whole(user.id)}`, timeOf(message.date)) ?? []);
  return first ? { is: "news", message: first, ...(rest.length ? { besides: rest } : {}) } : NOTHING;
}
/** Someone else's standing changed, which only an administrator hears of: it is news when they were out and are in. */
function changed(change: Fields, bot: Bot, number: string): Read {
  const conversation = placeOf(change.chat, bot), is = fields(change.new_chat_member);
  if (!conversation || conversation === "channel" || conversation.kind !== "group" || inside(change.old_chat_member) || !inside(is)) return NOTHING;
  const message = newcomer(is.user, conversation, `j${number}`, timeOf(change.date));
  return message ? { is: "news", message } : NOTHING;
}

function written(message: Fields, bot: Bot, edit: string | null): Read | null {
  const conversation = placeOf(message.chat, bot), id = whole(message.message_id);
  if (edit === null && (message.migrate_to_chat_id !== undefined || message.migrate_from_chat_id !== undefined)) return migrated(message, bot);
  // Whoever added them, in their own name or the group's.
  if (edit === null && message.new_chat_members !== undefined) return entered(message, bot);
  // In the name of a group or a channel, nobody says who it was.
  if (conversation === "channel" || message.sender_chat || fields(message.from).is_bot === true) return NOTHING;
  const from = senderOf(message.from);
  if (!conversation || id === undefined || !from) return null;
  const said = words(message.text) ?? words(message.caption), entities = message.text ? message.entities : message.caption_entities;
  const text = said === undefined ? undefined : fromTelegram(said, entities);
  if (edit !== null) {
    if (text === undefined || whole(message.edit_date) === undefined) return NOTHING;
    return { is: "news", message: { is: "edit", id: `e${edit}`, of: String(id), text, at: timeOf(message.edit_date), conversation, from } };
  }

  const media = mediaOf(message), unread = NOT_READ.find(([field]) => message[field])?.[1], empty = text === undefined && !media.length;
  if (empty && !unread && Object.keys(message).some((field) => SERVICE.test(field))) return NOTHING;
  const startToken = conversation.kind === "direct" ? /^\/start ([A-Za-z0-9_-]{1,64})$/.exec(text ?? "")?.[1] : undefined;
  // In a topic, what answers nobody comes as an answer to the message that began the topic.
  const reply = fields(message.reply_to_message), replyTo = reply.forum_topic_created ? undefined : whole(reply.message_id), album = words(message.media_group_id);
  const quoted = conversation.kind === "group" && replyTo !== undefined ? quotedOf(reply) : null;
  return {
    is: "news",
    message: {
      is: "message", id: String(id), at: timeOf(message.date), conversation, from,
      ...(startToken ? { startToken } : text === undefined ? {} : { text }), ...(media.length ? { media } : {}), ...(album ? { album } : {}),
      ...(replyTo === undefined ? {} : { replyTo: String(replyTo) }), ...(quoted ? { quoted } : {}), ...(unread || empty ? { unsupported: unread ?? "other" } : {}),
      // Written by who sent it, or it is not their word: what another bot made is not.
      forwarded: Boolean(message.forward_origin || message.is_automatic_forward || message.via_bot),
      mentioned: said !== undefined && called(said, entities, bot), ownNumber: false,
    },
  };
}

const inside = (member: unknown): boolean => { const { status, is_member } = fields(member); return status === "member" || status === "administrator" || status === "creator" || (status === "restricted" && is_member === true); };
/** The bot came into a group, is out of it, or may do something else there. */
function stands(change: Fields, bot: Bot, number: string): Read | null {
  const conversation = placeOf(change.chat, bot), was = inside(change.old_chat_member), is = fields(change.new_chat_member);
  if (conversation === "channel") return NOTHING;
  if (!conversation) return null;
  // Alone with someone, only their blocking the bot says anything: letting it again is heard when they write.
  if (conversation.kind === "direct") {
    const from = senderOf(change.from);
    return is.status === "kicked" && from ? { is: "news", message: { is: "blocked", id: `b${number}`, at: timeOf(change.date), conversation, from } } : NOTHING;
  }
  if (!was && !inside(is)) return NOTHING;
  // That it is out must not be lost for not saying who did it.
  const envelope = { at: timeOf(change.date), conversation, from: senderOf(change.from) ?? { id: String(bot.id) } };
  if (!inside(is)) return { is: "news", message: { is: "left", id: `l${number}`, ...envelope } };
  const may: Incoming = { is: "group", id: `g${number}`, ...envelope, reads: bot.readsAll || is.status === "administrator" || is.status === "creator" ? "all" : "mentioned", writes: is.status !== "restricted" || is.can_send_messages === true };
  return was ? { is: "news", message: may } : { is: "news", message: { is: "joined", bot: true, id: `j${number}`, ...envelope }, besides: [may] };
}

/** Security: the app says which button it was, and an app can say anything: only a button the bot's own message has, as
 * Telegram shows it, is a choice. */
function tapped(callback: Fields, bot: Bot): Read | null {
  if (fields(callback.from).is_bot === true) return NOTHING;
  const query = words(callback.id), from = senderOf(callback.from), language = words(fields(callback.from).language_code);
  if (!query || !from) return null;
  const message = fields(callback.message), id = whole(message.message_id), conversation = placeOf(message.chat, bot), data = callback.data, tap: Tap = { query, ...(language ? { language } : {}) };
  const rows = fields(message.reply_markup).inline_keyboard, buttons = Array.isArray(rows) ? rows.flatMap(list) : [];
  const text = typeof data === "string" && /^\d{1,2}$/.test(data) ? words(buttons.find(({ callback_data }) => callback_data === data)?.text) : undefined;
  if (text === undefined || id === undefined || !conversation || conversation === "channel" || fields(message.from).id !== bot.id) return { is: "nothing", tap };
  return {
    is: "news", tap: { ...tap, chosen: { text, chat: fields(message.chat).id as number, message: id, alone: conversation.kind === "direct" } },
    // The same tap twice is one: Telegram gives each a number of its own.
    message: { is: "message", id: `c${id}:${from.id}:${data as string}`, at: Date.now(), conversation, from, choice: text, replyTo: String(id), forwarded: false, mentioned: false, ownNumber: false },
  };
}

export function readUpdate(update: unknown, bot: Bot): Read {
  const all = fields(update), type = UPDATE_TYPES.find((one) => all[one] !== undefined), number = String(whole(all.update_id) ?? "");
  if (!type) return { is: "unreadable", type: "other" };
  const it = fields(all[type]);
  const read = type === "callback_query" ? tapped(it, bot) : type === "my_chat_member" ? stands(it, bot, number) : type === "chat_member" ? changed(it, bot, number) : written(it, bot, type === "edited_message" ? number : null);
  return read ?? { is: "unreadable", type };
}
