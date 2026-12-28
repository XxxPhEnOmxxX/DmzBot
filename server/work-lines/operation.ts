// The operation of a bot's lines of work (ADR 0034): what happened to each, when and by whom, and counts worked out from
// that and the usage ledger. Security invariant: nothing of what is said in a line is kept. What is written has a closed
// shape, so a field, a kind or a name that is not of it is refused.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { isOperatorKey, type OperatorKey } from "../../shared/bot-operators.ts";
import { LINE_EVENT_KINDS, type LineCounts, type LineEventKind, type LineOrigin, type LineTally } from "../../shared/work-lines.ts";
import { boundRetentionDays } from "../decision-log.ts";
import type { UsageRow } from "../usage-ledger.ts";
import type { Line, LineSession, WorkLines } from "./lines.ts";

const DAY_MS = 24 * 60 * 60_000, PRUNE_EVERY_MS = 60 * 60_000;
const ID = z.string().regex(/^[\w-]{1,128}$/);
const eventSchema = z.strictObject({
  line: ID, kind: z.enum(LINE_EVENT_KINDS),
  /** The conversation it happened in, when it was in one. */
  thread: ID.optional(),
  /** Who did it; absent: the bot's own work, or the server. */
  actor: z.custom<OperatorKey>(isOperatorKey).optional(),
  /** The line that goes on, of a "handed-over" alone. */
  to: ID.optional(),
}).refine(({ kind, to }) => (kind === "handed-over") === (to !== undefined));
export type LineEvent = z.infer<typeof eventSchema>;

export interface KeptLineEvent { id: number; line: string; origin: LineOrigin; label: string | null; thread: string | null; kind: LineEventKind; actor: OperatorKey | null; to: string | null; at: number }

/** The events in the lines' own file, so one is written with what it tells of. */
export function openLineEvents(db: DatabaseSync, now: () => number) {
  const add = db.prepare("INSERT INTO line_events (line, bot, origin, label, thread, kind, actor, to_line, at) SELECT id, bot, origin, label, ?2, ?3, ?4, ?5, ?6 FROM lines WHERE id = ?1");
  const ofBot = db.prepare("SELECT id, line, origin, label, thread, kind, actor, to_line AS \"to\", at FROM line_events WHERE bot = ? AND origin IS NOT NULL ORDER BY id");
  const prune = db.prepare("DELETE FROM line_events WHERE at < ?");
  const sign = db.prepare("UPDATE line_events SET actor = ? WHERE thread = ? AND kind = ? AND actor IS NULL");
  let prunedAt = 0;
  return {
    record(event: LineEvent): void {
      const { line, kind, thread, actor, to } = eventSchema.parse(event), at = now();
      if (!add.run(line, thread ?? null, kind, actor ?? null, to ?? null, at).changes) throw new Error("There is no such line of work.");
      if (at - prunedAt < PRUNE_EVERY_MS) return;
      prunedAt = at;
      prune.run(at - boundRetentionDays() * DAY_MS);
    },
    /** Who did what this conversation has no author of. */
    doneBy(thread: string, kind: LineEventKind, actor: OperatorKey): void { sign.run(actor, thread, kind); },
    /** Oldest first. */
    ofBot: (bot: string): KeptLineEvent[] => (ofBot.all(bot) as unknown as KeptLineEvent[]).map((row) => ({ ...row })),
  };
}

export interface LineOperationDeps {
  registry(): Pick<WorkLines, "eventsOf"> | null;
  linesOf(botId: string): Line[];
  sessionsOf(line: Line): LineSession[];
  /** The usage ledger's rows from then on. */
  usage(from: number): UsageRow[];
  now?(): number;
}
export interface OperationEvent { id: number; line: string; origin: LineOrigin; label: string | null; kind: LineEventKind; at: number; by: OperatorKey | null; to: string | null; costUsd: number | null }

type Session = { line: string; origin: LineOrigin; label: string | null; openedAt: number | null; endedAt: number | null; outcome: LineSession["outcome"]; open: boolean };
const none = (): LineTally => ({ sessions: 0, open: 0, done: 0, handedOver: 0, failed: 0, cancelled: 0, turns: 0, durationMs: 0, costUsd: null, unpriced: 0 });
const OUTCOMES = { done: "done", "handed-over": "handedOver", failed: "failed", cancelled: "cancelled" } as const;
/** In whole millionths, so that sums do not drift from the ledger's. */
const plus = (sum: number | null, cost: number): number => Math.round(((sum ?? 0) + cost) * 1e6) / 1e6;

export function createLineOperation({ registry, linesOf, sessionsOf, usage, now = Date.now }: LineOperationDeps) {
  /** The conversations of the bot's lines as they stand, and those of which only the events are left. */
  function sessionsOfBot(botId: string, events: readonly KeptLineEvent[]): Map<string, Session> {
    const all = new Map<string, Session>();
    for (const { line, origin, label, thread, kind, at } of events) {
      if (thread === null) continue;
      const known = all.get(thread) ?? { line, origin, label, openedAt: null, endedAt: null, outcome: null, open: false };
      if (kind === "opened") known.openedAt = at;
      else if (kind in OUTCOMES && origin !== "person" && origin !== "room") Object.assign(known, { endedAt: at, outcome: kind });
      all.set(thread, known);
    }
    for (const line of linesOf(botId)) for (const { thread, openedAt, endedAt, outcome } of sessionsOf(line)) {
      all.set(thread, { line: line.id, origin: line.origin, label: line.label, openedAt, endedAt, outcome, open: endedAt === null });
    }
    return all;
  }
  const spentBy = (botId: string, from: number): UsageRow[] => usage(from).filter((row) => row.botId === botId && Date.parse(row.at) >= from);

  return {
    /** Sessions opened, ended or at work since then, and those still open. A cost counts where the ledger has it: the turns
     * of each conversation, by when each ended. */
    countsOf(botId: string, since: number): LineCounts {
      const sessions = sessionsOfBot(botId, registry()?.eventsOf(botId) ?? []), spent = new Map<string, UsageRow[]>();
      if (sessions.size) for (const row of spentBy(botId, since)) if (sessions.has(row.threadId)) spent.set(row.threadId, [...spent.get(row.threadId) ?? [], row]);
      const total = none(), kinds = new Map<string, LineTally & { origin: LineOrigin; label: string | null }>();
      for (const [thread, { origin, label, openedAt, endedAt, outcome, open }] of sessions) {
        const rows = spent.get(thread) ?? [], ended = endedAt !== null && endedAt >= since;
        if (!open && !ended && !rows.length && (openedAt ?? 0) < since) continue;
        const key = JSON.stringify([origin, label]), kind = kinds.get(key) ?? { origin, label, ...none() };
        kinds.set(key, kind);
        for (const tally of [total, kind]) {
          tally.sessions += 1;
          if (open) tally.open += 1;
          if (ended && outcome) tally[OUTCOMES[outcome]] += 1;
          if (ended && openedAt !== null) tally.durationMs += endedAt - openedAt;
          tally.turns += rows.length;
          for (const { costUsd } of rows) if (costUsd === null) tally.unpriced += 1; else tally.costUsd = plus(tally.costUsd, costUsd);
        }
      }
      return { since, total, kinds: [...kinds.values()] };
    },
    /** The latest first. `costUsd`: what its conversation spent from it to the next thing that happened there. */
    eventsOf(botId: string, since: number): OperationEvent[] {
      const events = registry()?.eventsOf(botId) ?? [], last = new Map<string, OperationEvent>(), told: OperationEvent[] = [];
      const rows = events.length ? spentBy(botId, since).map((row) => ({ at: Date.parse(row.at), row })).sort((a, b) => a.at - b.at) : [];
      let next = 0;
      const spendUntil = (at: number): void => {
        for (; next < rows.length && rows[next]!.at < at; next++) {
          const { row } = rows[next]!, one = last.get(row.threadId);
          if (one && row.costUsd !== null) one.costUsd = plus(one.costUsd, row.costUsd);
        }
      };
      for (const { id, line, origin, label, thread, kind, at, actor, to } of events) {
        spendUntil(at);
        const one: OperationEvent = { id, line, origin, label, kind, at, by: actor, to, costUsd: null };
        if (thread !== null) last.set(thread, one);
        if (at >= since) told.push(one);
      }
      spendUntil(Infinity);
      return told.reverse();
    },
    now,
  };
}

export type LineOperation = ReturnType<typeof createLineOperation>;
