// What came by WhatsApp, in the words of the core. It reads an entry of the journal as the thread wrote it (`plainOf`),
// whatever its shape, and never throws: what it does not understand must not hold up what comes after.
import { createHash } from "node:crypto";

import type { Incoming, IncomingMedia, MediaKind, Sender } from "../driver.ts";

export type Read =
  | { is: "news"; message: Incoming }
  /** Nobody's word to the bot: a status, a list, a reaction, or what the apps tell each other. */
  | { is: "nothing" }
  /** Security: only its type, one of ours: it goes to the log. "sealed": a second cipher is over it. */
  | { is: "unreadable"; type: "entry" | "sealed" };

type Message = Extract<Incoming, { is: "message" }>;
type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {});
const words = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const whole = (value: unknown): number | undefined => (Number.isSafeInteger(value) && (value as number) > 0 ? value as number : undefined);
const timeOf = (value: unknown): number | undefined => { const at = whole(value); return at !== undefined && at < 1e14 ? at : undefined; };

/** The numbers of the protocol: `ProtocolMessage.Type` and `MessageAssociation.AssociationType`. */
const REVOKE = 0, MESSAGE_EDIT = 14, IN_ALBUM = 1;
/** The same file again, in another quality or as its moving picture: it comes on its own as well. */
const SAME_FILE = new Set([5, 10, 12, 19, 21, 22, 23, 24, 25]);
const WRAPS = ["ephemeralMessage", "deviceSentMessage", "documentWithCaptionMessage", "associatedChildMessage", "editedMessage", "groupMentionedMessage", "limitSharingMessage", "spoilerMessage", "botInvokeMessage", "botForwardedMessage"] as const;
const MOST_WRAPS = 8;
const SEEN_ONCE = ["viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension"] as const;
const FILES = [["imageMessage", "image"], ["audioMessage", "audio"], ["videoMessage", "document"], ["ptvMessage", "document"], ["documentMessage", "document"]] as const satisfies readonly (readonly [string, MediaKind])[];
/** Written by nobody, so nobody is told that it was not understood. */
const SILENT = new Set([
  "messageContextInfo", "senderKeyDistributionMessage", "fastRatchetKeySenderKeyDistributionMessage", "protocolMessage", "reactionMessage", "encReactionMessage", "pollUpdateMessage", "pollAddOptionMessage", "encEventResponseMessage",
  "keepInChatMessage", "pinInChatMessage", "albumMessage", "call", "callLogMesssage", "bcallMessage", "stickerSyncRmrMessage", "messageHistoryBundle", "messageHistoryNotice", "groupRootKeyShare",
  "statusMentionMessage", "groupStatusMentionMessage", "groupStatusMessage", "groupStatusMessageV2", "statusNotificationMessage",
]);
const NOT_READ: readonly (readonly [RegExp, NonNullable<Message["unsupported"]>])[] = [[/^(?:lottieS|s)ticker/, "sticker"], [/^(?:live)?location/i, "location"], [/^contact/, "contact"], [/^pollCreation/, "poll"]];

interface Address { user: string; by: "lid" | "phone" }
function addressOf(value: unknown): Address | null {
  const found = typeof value === "string" ? /^([1-9]\d{0,19})(?:_\d{1,3})?(?::\d{1,5})?@(lid|hosted\.lid|s\.whatsapp\.net|hosted)$/.exec(value) : null;
  return found ? { user: found[1]!, by: found[2]!.endsWith("lid") ? "lid" : "phone" } : null;
}

/** What a message says once out of what wraps it. */
interface Content { inside: Fields; passedOn: boolean; once: boolean; association: Fields }
function contentOf(message: unknown): Content {
  let inside = fields(message), association: Fields = {}, passedOn = false;
  for (let wraps = 0; ; wraps += 1) {
    const bound = fields(fields(inside.messageContextInfo).messageAssociation);
    if (Object.keys(bound).length) association = bound;
    const once = SEEN_ONCE.some((name) => inside[name]) || FILES.some(([name]) => fields(inside[name]).viewOnce);
    const wrap = WRAPS.find((name) => inside[name]);
    if (once || !wrap || wraps === MOST_WRAPS) return { inside, passedOn, once, association };
    if (wrap === "botForwardedMessage") passedOn = true;
    inside = fields(fields(inside[wrap]).message);
  }
}

const textOf = (inside: Fields): string | undefined => words(inside.conversation) ?? words(fields(inside.extendedTextMessage).text) ?? FILES.map(([name]) => words(fields(inside[name]).caption)).find(Boolean);

/** What `media` is given back to fetch the file, and to ask the phone for it again once WhatsApp let it go. Security: it
 * carries the key of the file, so it is kept sealed and goes to no log. */
export interface FileRef {
  type: "image" | "video" | "audio" | "document";
  id: string; chat: string; fromMe: boolean;
  /** Who wrote it, in a group. */
  participant?: string;
  mediaKey: string; directPath?: string; url?: string; fileSha256?: string; fileEncSha256?: string; fileLength?: number;
}
function mediaOf(inside: Fields, key: Pick<FileRef, "id" | "chat" | "fromMe" | "participant">): IncomingMedia[] {
  const found = FILES.find(([name]) => inside[name]);
  if (!found) return [];
  const [field, kind] = found, file = fields(inside[field]), mediaKey = words(file.mediaKey), directPath = words(file.directPath), url = words(file.url);
  if (!mediaKey || !(directPath || url)) return [];
  const bytes = whole(file.fileLength), mime = words(file.mimetype), name = words(file.fileName) ?? words(file.title), fileSha256 = words(file.fileSha256), fileEncSha256 = words(file.fileEncSha256);
  const ref: FileRef = {
    type: field === "ptvMessage" ? "video" : field.slice(0, -"Message".length) as FileRef["type"], ...key, mediaKey,
    ...(directPath ? { directPath } : {}), ...(url ? { url } : {}), ...(fileSha256 ? { fileSha256 } : {}), ...(fileEncSha256 ? { fileEncSha256 } : {}), ...(bytes ? { fileLength: bytes } : {}),
  };
  return [{ ref: JSON.stringify(ref), kind: kind === "audio" && file.ptt === true ? "voice" : kind, ...(bytes ? { bytes } : {}), ...(mime ? { mime } : {}), ...(name ? { name } : {}) }];
}

const contextOf = (inside: Fields): Fields => Object.values(inside).map((one) => fields(fields(one).contextInfo)).find((one) => Object.keys(one).length) ?? {};
/** Security: any sign is enough, since what was passed on is not the word of who sent it. */
const isPassedOn = (context: Fields): boolean => ["isForwarded", "forwardingScore", "forwardedNewsletterMessageInfo", "forwardedAiBotMessageInfo", "businessMessageForwardInfo", "forwardOrigin"].some((sign) => Boolean(context[sign]));

function answered(context: Fields, chat: string): Pick<Message, "replyTo" | "quoted"> {
  const replyTo = words(context.stanzaId);
  if (!replyTo) return {};
  const { inside, once } = contentOf(context.quotedMessage), by = addressOf(context.participant);
  const text = once ? undefined : textOf(inside), media = once ? [] : mediaOf(inside, { id: replyTo, chat, fromMe: false });
  if (text === undefined && !media.length) return { replyTo };
  return { replyTo, quoted: { ...(by?.by === "lid" ? { from: { id: by.user } } : {}), ...(text === undefined ? {} : { text }), ...(media.length ? { media } : {}) } };
}

/** With another account it is another conversation: the ids of messages are only told apart within one. */
const directOf = (account: string, lid: string | undefined, phone: string | undefined): string => `${account}/${lid ?? `phone/${phone}`}`;
/** The day where the server is. */
const dayOf = (at: number): string => { const day = new Date(at); return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-"); };
/** Security: a phone changes hands, so a conversation known by it alone is of one day, and the next has another. Never in
 * the thread, whose clock stays in the zone it started in when the server's changes. */
export const onDay = (conversation: string, at: number): string => (/^\d+\/phone\/\d+$/.test(conversation) ? `${conversation}/${dayOf(at)}` : conversation);
/** Who a phone is for that day. */
const passingId = (account: string, phone: string, at: number): string => `day/${createHash("sha256").update(`${account}/${phone}/${dayOf(at)}`).digest("base64url")}`;
/** The conversation of these addresses of one person, null when they are no person's. Of a phone alone, `onDay` completes it. */
export function conversationOf(account: string, ...given: unknown[]): string | null {
  const found = given.map(addressOf), lid = found.find((one) => one?.by === "lid")?.user, phone = found.find((one) => one?.by === "phone")?.user;
  return lid || phone ? directOf(account, lid, phone) : null;
}

const NOTHING: Read = { is: "nothing" };
export const isGroupAddress = (value: unknown): value is string => typeof value === "string" && /^\d[\d-]{0,40}@g\.us$/.test(value);

/** The conversation of a message and who wrote it, null when it is of neither a person nor a group. */
function placeOf(account: string, key: Fields, at: number, name: string | undefined, fromMe: boolean): Pick<Incoming, "conversation" | "from"> | null {
  const chat = key.remoteJid, group = isGroupAddress(chat);
  const addresses = (group ? [key.participant, key.participantAlt] : [chat, key.remoteJidAlt]).map(addressOf);
  const lid = addresses.find((one) => one?.by === "lid")?.user, phone = addresses.find((one) => one?.by === "phone")?.user;
  if (!addresses[0]) return null;
  const known = phone === undefined ? undefined : passingId(account, phone, at);
  const from: Sender = fromMe ? { id: account } : { ...(lid ? { id: lid, ...(known && !group ? { aliases: [known] } : {}) } : { id: known!, passing: true }), ...(phone ? { phone: `+${phone}` } : {}), ...(name ? { name } : {}) };
  return { conversation: group ? { id: `${account}/${chat}`, kind: "group" } : { id: onDay(directOf(account, lid, phone), at), kind: "direct" }, from };
}

/** `GROUP_PARTICIPANT_ADD`, `_INVITE` and `_ADD_REQUEST_JOIN`, which the library takes for the same thing. */
const CAME_IN = new Set([27, 31, 71]);
export interface Entry { id: string; at: number; from: Pick<Sender, "id" | "aliases" | "passing" | "phone"> }

/** Who came into a group, out of the stub message the library writes of the notice; null when it tells of nobody.
 * Privacy: a phone says who only through `passingId`. It goes apart, for the check of who is blocked, as with a message.
 * The same notice gives the same ids. */
export function entriesOf(stub: unknown, account: string, isMe: (jid: string) => boolean): { group: string; entries: Entry[] } | null {
  const { key, messageStubType, messageTimestamp, messageStubParameters: told } = fields(stub), { remoteJid: group, id: notice } = fields(key);
  if (!isGroupAddress(group) || !CAME_IN.has(messageStubType as number) || !Array.isArray(told)) return null;
  const at = timeOf(Number(messageTimestamp) * 1000) ?? Date.now();
  const entries = told.flatMap((one: unknown): Entry[] => {
    let participant: Fields;
    try { participant = fields(JSON.parse(String(one))); } catch { return []; }
    const given = [participant.id, participant.lid, participant.phoneNumber];
    if (given.some((jid) => typeof jid === "string" && isMe(jid))) return [];
    const addresses = given.map(addressOf), lid = addresses.find((found) => found?.by === "lid")?.user, phone = addresses.find((found) => found?.by === "phone")?.user;
    const known = phone === undefined ? undefined : passingId(account, phone, at);
    if (!lid && !known) return [];
    const from = { ...(lid ? { id: lid, ...(known ? { aliases: [known] } : {}) } : { id: known!, passing: true as const }), ...(phone ? { phone: `+${phone}` } : {}) };
    // Without the id of the notice, the minute is what tells one coming in from the next.
    return [{ id: words(notice) ? `join/${notice as string}/${from.id}` : `join/${group}/${from.id}/${Math.floor(at / 60_000)}`, at, from }];
  });
  return entries.length ? { group, entries } : null;
}

/** `account` is the channel's own account, by the id it is known by. */
export function readNews(entry: unknown, account: string): Read {
  const { key: keyed, at: sentAt, name: shown, message, unopened } = fields(entry), key = fields(keyed), id = words(key.id), chat = words(key.remoteJid);
  if (!id || !chat) return { is: "unreadable", type: "entry" };
  const at = timeOf(sentAt) ?? Date.now(), name = words(shown), fromMe = key.fromMe === true;
  const place = placeOf(account, key, at, name, fromMe);
  if (!place) return NOTHING;
  const envelope = { at, ...place };
  if (unopened === true) return { is: "news", message: { is: "message", id, ...envelope, unsupported: "other", forwarded: false, mentioned: false, ownNumber: fromMe } };

  const writer = isGroupAddress(chat) ? words(key.participant) : undefined;
  const { inside, passedOn, once, association } = contentOf(message), protocol = fields(inside.protocolMessage), target = fields(protocol.key), of = words(target.id);
  if (inside.protocolMessage) {
    // The key is as its writer sees it: someone else's message is not theirs to change.
    if (!of || target.fromMe !== true) return NOTHING;
    if ((protocol.type ?? REVOKE) === REVOKE) return { is: "news", message: { is: "delete", id: `d${of}`, of, ...envelope } };
    const text = protocol.type === MESSAGE_EDIT ? textOf(contentOf(protocol.editedMessage).inside) : undefined, editedAt = timeOf(protocol.timestampMs);
    return text === undefined ? NOTHING : { is: "news", message: { is: "edit", id: `e${of}:${editedAt ?? id}`, of, text, ...envelope, at: editedAt ?? at } };
  }
  if (inside.secretEncryptedMessage) return { is: "unreadable", type: "sealed" };
  if (SAME_FILE.has(association.associationType as number)) return NOTHING;

  const said = Object.keys(inside).filter((one) => inside[one] && !SILENT.has(one));
  if (!said.length) return NOTHING;
  const text = once ? undefined : textOf(inside), media = once ? [] : mediaOf(inside, { id, chat, fromMe, ...(writer ? { participant: writer } : {}) }), context = contextOf(inside), album = association.associationType === IN_ALBUM ? words(fields(association.parentMessageKey).id) : undefined;
  const unread = NOT_READ.find(([names]) => said.some((one) => names.test(one)))?.[1], lost = !media.length && FILES.some(([one]) => inside[one]);
  return {
    is: "news",
    message: {
      is: "message", id, ...envelope, ...(text === undefined ? {} : { text }), ...(media.length ? { media } : {}), ...(album ? { album } : media.some(({ kind }) => kind === "image" || kind === "document") ? { joins: true as const } : {}), ...answered(context, chat),
      ...(unread || lost || (text === undefined && !media.length) ? { unsupported: unread ?? "other" } : {}),
      forwarded: passedOn || isPassedOn(context), mentioned: fields(entry).mentioned === true, ownNumber: fromMe,
    },
  };
}
