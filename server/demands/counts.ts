// Counts of a bot's demands (ADR 0036), worked out from their record and the usage ledger. Security invariant: nothing of
// what a demand is about goes into them: a kind is the configuration's word for it.
import { DEMAND_STATUSES, type DemandCounts, type DemandSpend, type DemandStatus, type DemandTally } from "../../shared/demands.ts";
import type { UsageRow } from "../usage-ledger.ts";
import type { DemandStore, WorkedDemand } from "./store.ts";

export interface DemandCountsDeps {
  demands: Pick<DemandStore, "worked" | "turnsBeside">;
  /** The usage ledger's rows from then on. */
  usage(from: number): UsageRow[];
}

const place = (thread: string, bot: string): string => JSON.stringify([thread, bot]);

function spendOf(demands: readonly WorkedDemand[], spent: ReadonlyMap<string, readonly UsageRow[]>): DemandSpend {
  const rows = [...new Set(demands.flatMap(({ runs }) => runs))].flatMap((run) => spent.get(run) ?? []), priced = rows.flatMap(({ costUsd }) => (costUsd === null ? [] : [costUsd]));
  return {
    demands: demands.length, turns: rows.length,
    durationMs: demands.reduce((sum, { createdAt, closedAt }) => sum + (closedAt === null ? 0 : closedAt - createdAt), 0),
    // In whole millionths, so that a sum does not drift from the ledger's.
    costUsd: priced.length ? Math.round(priced.reduce((sum, cost) => sum + cost, 0) * 1e6) / 1e6 : null,
    unpriced: rows.length - priced.length,
  };
}

export function createDemandCounts({ demands, usage }: DemandCountsDeps) {
  /** A row names its conversation and not its execution. A bot has one turn at a time in a conversation, so a row is of the
   * execution whose turn had begun last when the engine started: a turn may be booked after the next one began. */
  function spentByRun(botId: string, since: number): Map<string, UsageRow[]> {
    const begun = new Map<string, { run: string; at: number }[]>(), spent = new Map<string, UsageRow[]>();
    for (const { thread, bot, run, at } of demands.turnsBeside(botId, since)) {
      const key = place(thread, bot), turns = begun.get(key);
      if (turns) turns.push({ run, at }); else begun.set(key, [{ run, at }]);
    }
    if (begun.size) for (const row of usage(since)) {
      if (Date.parse(row.at) < since) continue;
      const started = Date.parse(row.startedAt ?? row.at), run = begun.get(place(row.threadId, row.botId))?.findLast(({ at }) => at <= started)?.run;
      const rows = run === undefined ? undefined : spent.get(run);
      if (rows) rows.push(row); else if (run !== undefined) spent.set(run, [row]);
    }
    return spent;
  }

  return function countsOf(botId: string, since: number): DemandCounts {
    const worked = demands.worked(botId, since), spent = worked.length ? spentByRun(botId, since) : new Map<string, UsageRow[]>();
    const tally = (some: readonly WorkedDemand[]): DemandTally => ({
      ...spendOf(some, spent),
      statuses: DEMAND_STATUSES.flatMap((status: DemandStatus) => { const at = some.filter((one) => one.status === status); return at.length ? [{ status, ...spendOf(at, spent) }] : []; }),
    });
    const kinds = [...new Set(worked.map(({ label }) => label))].sort((a, b) => a.localeCompare(b));
    return { since, total: tally(worked), kinds: kinds.map((label) => ({ label, ...tally(worked.filter((one) => one.label === label)) })) };
  };
}
export type DemandCountsOf = ReturnType<typeof createDemandCounts>;
