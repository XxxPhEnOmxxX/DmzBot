// What is kept of a message of a group (spec 2026-12-27-96, section 3), decided before anything of it is written.
// Security invariant: it is nothing until someone who may let the bot in, and nothing when that cannot be told.
import type { Incoming, Sender } from "./driver.ts";

/** "called": it reads what calls it. "follows": it reads everything, and speaks when called. "acts": it also speaks first. */
export type GroupMode = "called" | "follows" | "acts";
export type Standing =
  | { is: "pending" | "stopped" | "refused" | "out" }
  /** `readsSince`: nothing written before it is read; null while the group was not told that the bot reads all of it,
   * which only a mode that does so waits for. */
  | { is: "active"; mode: GroupMode; bots: readonly string[]; readsSince: number | null };

export interface GroupFacts {
  /** It answers a message that a bot sent there. */
  answersBot: boolean;
  /** Whoever wrote it is blocked in the channel. */
  blocked: boolean;
  /** The message it changes or takes back was kept. */
  known: boolean;
}
/** "called": the bot was called. "batch": to be read with what else is said there. */
export type Keep = "nothing" | "called" | "batch";
/** What someone wrote, or did to what they had written. */
export type Written = Extract<Incoming, { is: "message" | "edit" | "delete" }>;

const WHOLE: Record<GroupMode, boolean> = { called: false, follows: true, acts: true };

export const isWritten = (message: Incoming): message is Written => message.is === "message" || message.is === "edit" || message.is === "delete";

export function keepsOf(standing: Standing | null, message: Incoming, { answersBot, blocked, known }: GroupFacts): Keep {
  // Redundant on purpose: a group that is not active has no mode either, so each of the first two checks covers the other.
  if (standing?.is !== "active" || !Object.hasOwn(WHOLE, standing.mode) || standing.bots.length === 0) return "nothing";
  const whole = WHOLE[standing.mode], since = standing.readsSince;
  if (blocked || !isWritten(message) || (since === null ? whole : message.at < since)) return "nothing";
  // A change calls nobody.
  if (message.is !== "message") return !known ? "nothing" : whole ? "batch" : "called";
  if (message.ownNumber) return "nothing";
  // Whoever wrote what is passed on was not talking to the bot.
  if (!message.forwarded && (message.mentioned || answersBot)) return "called";
  return whole && (message.text || message.media?.length) ? "batch" : "nothing";
}

const seen = ({ id, name }: Sender): Sender => ({ id, ...(name === undefined ? {} : { name }) });

/** The message as it is kept: of who wrote it, only what tells them apart there and the name they show; of a file nobody
 * asked the bot about, only that it came; of what it answers, nothing unless the bot was called. */
export function keptOf(message: Written, keep: Exclude<Keep, "nothing">): Written {
  const { name: _title, ...conversation } = message.conversation;
  const kept = { ...message, conversation, from: seen(message.from) };
  if (kept.is !== "message") return kept;
  const { quoted, media, ...own } = kept;
  if (keep === "called") return { ...kept, ...(quoted ? { quoted: { ...quoted, ...(quoted.from ? { from: seen(quoted.from) } : {}) } } : {}) };
  return media === undefined ? own : { ...own, media: media.map((one) => (one.kind === "voice" ? one : { ref: "", kind: one.kind, ...(one.name === undefined ? {} : { name: one.name }) })) };
}
