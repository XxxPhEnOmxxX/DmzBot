// How long someone may still be answered in free words, where the service closes that some time after they wrote.
import type { MessengerAbilities } from "./driver.ts";

/** Ours: what leaves this close to the end may get there after it. */
export const WINDOW_SLACK_MS = 5 * 60_000;

/** `lastAt`: when they last wrote, by their own clock and not when it arrived here; null where they never did. Null: it
 * never closes. */
export function openUntil({ replyWindowMs }: Pick<MessengerAbilities, "replyWindowMs">, lastAt: number | null): number | null {
  if (replyWindowMs === null) return null;
  return lastAt === null ? 0 : lastAt + replyWindowMs - WINDOW_SLACK_MS;
}
