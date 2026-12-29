// When what was said in a group, with nobody calling the bot, is read (spec 2026-12-27-96, section 7): so many
// messages, or so long since the first one not read, whichever comes first.
import type { GroupBatch } from "../identity/messenger-groups.ts";

const MINUTE = 60_000;

export interface Unread {
  receivedAt: number;
  /** Whether there is something in it for the model: a sticker or a notice of the service is not. */
  worth: boolean;
}
/** `take`: how many of the oldest. */
export type Batch = { is: "none" } | { is: "wait"; ms: number } | { is: "read" | "drop"; take: number };

export function batchOf(unread: readonly Unread[], { size, minutes }: GroupBatch, now: number): Batch {
  const [first] = unread;
  if (!first) return { is: "none" };
  const left = first.receivedAt + minutes * MINUTE - now;
  if (unread.length < size && left > 0) return { is: "wait", ms: left };
  const take = Math.min(size, unread.length);
  return { is: unread.slice(0, take).some(({ worth }) => worth) ? "read" : "drop", take };
}
