// What becomes of a learned skill nobody uses, from the working days since its last use. No model, no clock, no disk.
import type { UsageRow } from "../usage-ledger.ts";
import { PROVEN_ENGINES } from "./engines.ts";

export const IDLE_AFTER_DAYS = 14;
/** Counted from the last use too, not from the day it became idle. */
export const ARCHIVE_AFTER_DAYS = 30;

export type LedgerTurn = Pick<UsageRow, "at" | "turn" | "botId" | "driverKind">;

/** UTC days with a turn of the bot after the day of `since`, and whether a turn after `since` ran on an engine that may
 * have read the skill without the server seeing it. */
export function workDaysAfter(rows: readonly LedgerTurn[], botId: string, since: number): { days: number; unproven: boolean } {
  const first = new Date(since).toISOString().slice(0, 10), days = new Set<string>();
  let unproven = false;
  for (const row of rows) {
    if (row.turn !== true || row.botId !== botId) continue;
    const at = Date.parse(row.at);
    if (at <= since) continue;
    if (!PROVEN_ENGINES.has(row.driverKind)) unproven = true;
    const day = new Date(at).toISOString().slice(0, 10);
    if (day > first) days.add(day);
  }
  return { days: days.size, unproven };
}

export function decide(input: { days: number; unproven: boolean; protected: boolean }): "keep" | "idle" | "archive" {
  if (input.protected || input.unproven || input.days < IDLE_AFTER_DAYS) return "keep";
  return input.days < ARCHIVE_AFTER_DAYS ? "idle" : "archive";
}

/** Every name a text calls as `/name`, or as the `$name` Codex reads. A path's words count too: a skill kept by mistake
 * costs a line, one archived by mistake is missing when its routine runs. */
export function citedSkills(texts: readonly string[]): ReadonlySet<string> {
  return new Set(texts.flatMap((text) => [...text.matchAll(/[/$]([a-z0-9][a-z0-9-]*)/gi)].map((match) => match[1]!.toLowerCase().replace(/-+$/, ""))));
}
