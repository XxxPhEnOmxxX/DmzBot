// When the person who owes the next step is asked again (R3 Q5, U4): the bot's own number of questions and the spaces
// between them, held by the person's quiet hours. The first question counts, and any word of the person starts over.
import type { Demand } from "../../shared/demands.ts";
import type { FollowUps } from "../../shared/follow-ups.ts";

export interface AskSettings extends FollowUps {
  /** When the quiet hours this instant falls in end; null outside them. */
  quietUntil(at: number): number | null;
}

const DAY = 24 * 60 * 60_000;

/** The time of the next question, never before `now`; for the last one, the end of its space. "stop": no more questions. */
export function nextAsk(demand: Demand, { max, days, quietUntil }: AskSettings, now: number): { at: number } | "stop" {
  if (max === 0) return "stop";
  const space = days[Math.min(Math.max(demand.asked, 1), days.length) - 1]!;
  const at = (demand.askedAt ?? demand.updatedAt) + space * DAY;
  if (demand.asked >= max) return at <= now ? "stop" : { at };
  const due = Math.max(at, now);
  return { at: quietUntil(due) ?? due };
}
