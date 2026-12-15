// The audience rule of a server (ADR 0011) and of a Team Cloud (docs/team-cloud.md). Everything stored carries an audience: `team` (everyone),
// `room:<id>` (whoever sees the room) or `member:<person>` (that person only: an Admin is no exception). A turn reads
// only inputs whose audience includes everyone who will see its answer, and writes only into its own audience. On a My
// Cloud one person uses everything, so every audience there is the team's and nothing here changes what that Cloud does.
import { createHash } from "node:crypto";

import { isPersonKey } from "../shared/bot-access.ts";

export type Audience = "team" | `room:${string}` | `member:${string}`;

export const TEAM_AUDIENCE: Audience = "team";
/** The audience a server's conversation is private to once its person was lost: whoever has bots.manage and reads the
 * bot (bot-visibility.ts). Never a person. */
export const BOT_MANAGERS_KEY = `p_${createHash("sha256").update("bot-managers").digest("base64url").slice(0, 22)}`;
const ID = /^[\w-]{1,200}$/;

export function roomAudience(groupId: string): Audience {
  return `room:${groupId}`;
}

export function memberAudience(person: string): Audience {
  return `member:${person}`;
}

export function parseAudience(value: unknown): Audience | null {
  if (value === "team") return "team";
  if (typeof value !== "string") return null;
  const match = /^(room|member):([\w-]{1,200})$/.exec(value);
  return match ? (value as Audience) : null;
}

export function audienceRoom(audience: Audience): string | null {
  return audience.startsWith("room:") ? audience.slice("room:".length) : null;
}

export function audienceMember(audience: Audience): string | null {
  return audience.startsWith("member:") ? audience.slice("member:".length) : null;
}

/** The read rule: an input reaches a turn only when everyone who sees the turn's answer may see the input. The team's
 * things reach every turn; a room's only that room's turns; a member's only that member's own. */
export function mayRead(input: Audience, turn: Audience): boolean {
  return input === "team" || input === turn;
}

/** The write rule: a turn writes into its own audience, never a wider or another one. */
export function writesInto(turn: Audience): Audience {
  return turn;
}

export interface AudienceViewer {
  admin: boolean;
  /** The viewer's person key; null for a session that has none. */
  person: string | null;
  seesRoom(groupId: string): boolean;
}

/** Whether one person may see something of this audience: the team's, the rooms they see (an Admin every room), and
 * their own. A person's private chat is theirs alone: no role, an Admin's or the Owner's, sees another person's. */
export function audienceIncludes(audience: Audience, viewer: AudienceViewer): boolean {
  if (audience === "team") return true;
  const room = audienceRoom(audience);
  if (room !== null) return viewer.admin || viewer.seesRoom(room);
  const person = audienceMember(audience);
  return person !== null && viewer.person !== null && person === viewer.person;
}

/** Where a bot's memory for an audience lives: the bot's own folder is the team's layer; a room's and a member's layers
 * are sibling folders (never inside the bot's folder, which every turn of that bot can read). */
export function layerId(botId: string, audience: Audience): string {
  if (audience === "team") return botId;
  const room = audienceRoom(audience);
  if (room !== null) return `${botId}--room-${room}`;
  return `${botId}--member-${audienceMember(audience)}`;
}

const LAYER = /^([\w-]+?)--(room|member)-([\w-]+)$/;

export function isLayerId(id: string): boolean {
  return LAYER.test(id);
}

/** The bot a layer belongs to; a bot's own id as it is. */
export function baseBotId(id: string): string {
  const match = LAYER.exec(id);
  return match ? match[1]! : id;
}

export function layerAudience(id: string): Audience {
  const match = LAYER.exec(id);
  if (!match) return "team";
  return match[2] === "room" ? roomAudience(match[3]!) : memberAudience(match[3]!);
}

/** A conversation's audience from where it is and who opened it: a room's is the room's; a person's conversation with a
 * bot is theirs; the bot's main chat, and a conversation nobody or a marker (nobody, outside) opened, is the team's. */
export function threadAudienceFrom(input: { room: string | null | undefined; starter: string | undefined; markers: ReadonlySet<string> }): Audience {
  if (input.room) return roomAudience(input.room);
  const starter = input.starter;
  if (!starter || !ID.test(starter) || input.markers.has(starter)) return "team";
  return memberAudience(starter);
}

/** A bot's conversation, as a server's audience rule reads it. */
export interface ServerConversation {
  /** Who the bot reports to now; null for a bot nobody owns. */
  owner: string | null;
  /** The room or conversation a bot opened this one from. */
  openedFrom?: string;
}

export interface ServerConversations {
  room(threadId: string): string | null | undefined;
  starter(threadId: string): string | undefined;
  markers: ReadonlySet<string>;
  nobody: string;
  /** undefined when no bot has this conversation. */
  conversation(threadId: string): ServerConversation | undefined;
}

/** A conversation's audience on a server, where the team has none (ADR 0011, items 2.1 and 2.7): a room's is the room's;
 * one a person opened or was recorded on is theirs; one a bot opened from a room or another conversation has that one's.
 * Security invariant: one of a person's bot whose person was lost (thread-starters.json damaged or a save lost before a
 * restart) is whoever manages bots and reads the bot's, never the bot's owner's; what resolves to none of these (its
 * source is gone, the bot has no owner, no bot has it) is private to nobody, never to everyone. */
export function serverThreadAudience(threadId: string, at: ServerConversations): Audience {
  const followed = new Set<string>();
  for (let id = threadId; !followed.has(id);) {
    const room = at.room(id);
    if (room) return roomAudience(room);
    const starter = at.starter(id);
    if (starter && ID.test(starter) && !at.markers.has(starter)) return memberAudience(starter);
    const conversation = at.conversation(id);
    if (!conversation) break;
    if (conversation.openedFrom === undefined) {
      const { owner } = conversation;
      // One marked as nobody's was opened for nobody, which whoever manages bots is not either.
      return starter === undefined && owner !== null && isPersonKey(owner) ? memberAudience(BOT_MANAGERS_KEY) : memberAudience(at.nobody);
    }
    followed.add(id);
    id = conversation.openedFrom;
  }
  return memberAudience(at.nobody);
}
