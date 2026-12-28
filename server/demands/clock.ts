// The one clock of the demands (ADR 0036): when a check is due, the server starts a turn of the bot that has the demand.
// What is due in one line goes in one turn. The wake is written with the start of its execution (lifecycle.ts), so a stop
// before it leaves the demand due and a stop after it does not repeat it.
import { type Demand, isFollowed } from "../../shared/demands.ts";
import { startDueTimer } from "../due-timer.ts";
import { compareWaiting } from "../waiting-order.ts";
import { byUrgency, WAKE_BATCH } from "./rules.ts";
import type { DemandStore } from "./store.ts";
import { type Answered, wakePrompt, type WakeReason } from "./wake-prompt.ts";

/** How long what could not be woken now (its bot is paused, its conversation busy, no place free) waits for another look. */
export const WAKE_RETRY_MS = 15_000;
/** A turn the server refused to start is asked for again this often, this many times; then it counts as a failed one. */
export const WAKE_REFUSED_MS = 60_000;
export const WAKE_TRIES = 60;

export interface WakePlace { thread: string; room?: string }

export interface DemandClockDeps {
  demands: Pick<DemandStore, "list" | "nextCheckAfter">;
  /** No execution of it goes on, and nothing it waits for is open. */
  free(demand: Demand): boolean;
  why(demand: string): WakeReason | undefined;
  /** When the person who owes its step is asked again, told the time this look began at. Without it, each check that comes due asks. */
  nextAsk?(demand: Demand, now: number): { at: number } | "stop";
  postpone?(demand: Demand, at: number): void;
  /** It is asked where a person has one question in front of them at a time. */
  oneAtATime?(demand: Demand): boolean;
  /** What the resource bot of its group brought back about it. */
  told?(demand: string): readonly string[];
  /** What the person answered about it and the bot has not heard; `heard` once its turn began. */
  answers?(demand: string): readonly Answered[];
  heard?(demands: readonly string[]): void;
  now(): number;
  /** The bot, or a group it is in, is paused. */
  held(bot: string): boolean;
  /** The one place that asks whether the line is paused or a person took it over. */
  heldLine(line: string): "paused" | "taken" | null;
  /** The person it is for has an account and still reaches the bot. */
  may(demand: Demand): boolean;
  /** Where its turn runs: the line's conversation, opened when there is none. Null: it cannot be known now. */
  place(demand: Demand): WakePlace | null;
  busy(bot: string, place: WakePlace): boolean;
  /** Every place the bot has for work is taken. */
  full(bot: string, place: WakePlace): boolean;
  /** Told of a line's first demand each time it finds no place. */
  waiting(demand: Demand, place: WakePlace): void;
  /** Starts the turn, whose execution carries `demands`; rejects when the server refused it. */
  start(bot: string, place: WakePlace, prompt: string, demands: readonly Demand[]): Promise<void>;
  /** The refusal is a pause or a busy conversation, which is waited for however long. */
  waits(error: unknown): boolean;
  /** One that a group was asked and no bot has yet (assign.ts). */
  unassigned?(demand: Demand): Promise<void>;
  stop(demand: Demand, reason: "access" | "no-answer"): void;
  failed(demands: string[]): void;
  log(line: string): void;
}

export interface DemandClock { poke(): void; stop(): void }

/** Security invariant: one turn acts for one person, and what came from outside shares none with what did not. A run that
 * has a conversation of its own goes on in it alone. */
const whose = ({ person, origin, run }: Demand): string => JSON.stringify([person, run?.thread ?? "", origin.kind, origin.kind === "person" ? "" : origin.source, origin.kind === "routine" ? origin.ref ?? "" : ""]);

const least = (values: readonly (number | null)[]): number | null => values.reduce<number | null>((min, value) => (value === null ? min : min === null ? value : Math.min(min, value)), null);

export function createDemandClock(deps: DemandClockDeps): DemandClock {
  const { demands, now } = deps;
  const refused = new Map<string, { tries: number; until: number }>();
  /** Something changed since the last look, so what is due is looked at now and not at the next retry. */
  let changed = true, looked = 0;

  /** What is due only because a person owes it is asked about when its time came, and there is an end to asking. */
  function toAsk(line: string, one: Demand, at: number): boolean {
    if (one.owes !== "person" || deps.why(one.id) !== undefined) return true;
    const next = deps.nextAsk?.(one, at) ?? { at };
    if (next === "stop") { deps.stop(one, "no-answer"); return false; }
    if (next.at > at) { deps.postpone?.(one, next.at); return false; }
    if (!deps.oneAtATime?.(one)) return true;
    // The last one asked is the one in front of the person; the others wait for its end, and count no question.
    const front = demands.list({ line, open: true }).filter((other) => isFollowed(other.status) && other.owes === "person" && other.person === one.person)
      .reduce((last, other) => (((other.askedAt ?? 0) - (last.askedAt ?? 0) || Number(other.id > last.id)) > 0 ? other : last), one);
    if (front.id === one.id) return true;
    if (front.nextCheckAt! > at) deps.postpone?.(one, front.nextCheckAt!);
    return false;
  }

  async function wake(line: string, due: Demand[]): Promise<void> {
    const at = now(), held = refused.get(line);
    if (held && at < held.until) return;
    const free = due.filter((one) => deps.free(one));
    const bot = free[0]?.owner;
    if (!bot || deps.held(bot) || deps.heldLine(line) !== null) return;
    const reached = free.filter((one) => deps.may(one) || (deps.stop(one, "access"), false)).filter((one) => toAsk(line, one, at));
    const allowed = reached.filter((one) => whose(one) === whose(reached[0]!)).slice(0, WAKE_BATCH);
    const [first] = allowed, place = first && deps.place(first);
    if (!place || deps.busy(bot, place)) return;
    if (deps.full(bot, place)) return deps.waiting(first, place);
    try {
      await deps.start(bot, place, wakePrompt(allowed.map((demand) => { const why = deps.why(demand.id), answers = deps.answers?.(demand.id) ?? [], told = deps.told?.(demand.id) ?? []; return { demand, ...(why ? { why } : {}), ...(answers.length ? { answers } : {}), ...(told.length ? { told } : {}) }; })), allowed);
      deps.heard?.(allowed.map(({ id }) => id));
      refused.delete(line);
    } catch (error) {
      if (deps.waits(error)) return;
      const tries = (held?.tries ?? 0) + 1;
      // Privacy: the refusal's words may name what the demand is about.
      if (tries === 1) deps.log(`wake refused: ${error instanceof Error ? error.name : "error"}`);
      if (tries < WAKE_TRIES) { refused.set(line, { tries, until: at + WAKE_REFUSED_MS }); return; }
      refused.delete(line);
      deps.failed(allowed.map(({ id }) => id));
    }
  }

  async function look(): Promise<void> {
    changed = false;
    looked = now();
    const lines = new Map<string, Demand[]>();
    const free: Demand[] = [];
    for (const demand of demands.list({ checkBy: looked })) {
      // One a group has not given to a bot yet has no line to wake.
      if (demand.line === null) free.push(demand);
      else lines.set(demand.line, [...(lines.get(demand.line) ?? []), demand]);
    }
    for (const demand of free.sort(byUrgency)) {
      try { await deps.unassigned?.(demand); } catch (error) { deps.log(`not given out: ${error instanceof Error ? error.name : "error"}`); }
    }
    const waiting = [...lines].map(([line, due]) => {
      due.sort(byUrgency);
      const dueAt = least(due.map((one) => one.dueAt));
      return { line, due, id: due[0]!.id, since: least(due.map((one) => one.nextCheckAt))!, urgent: due.some((one) => one.urgent), ...(dueAt === null ? {} : { dueAt }) };
    }).sort((a, b) => compareWaiting(a, b, looked));
    for (const { line, due } of waiting) {
      try { await wake(line, due); } catch (error) { deps.log(`wake failed: ${error instanceof Error ? error.name : "error"}`); }
    }
  }

  const timer = startDueTimer({
    run: look, now, retryMs: WAKE_RETRY_MS,
    next: () => {
      const at = now();
      if (demands.list({ checkBy: at }, { limit: 1 }).length === 0) return demands.nextCheckAfter(at);
      return changed ? at : least([looked + WAKE_RETRY_MS, demands.nextCheckAfter(at)]);
    },
    onError: (error) => { deps.log(`clock: ${error instanceof Error ? error.name : "error"}`); },
  });
  return { poke: () => { changed = true; timer.poke(); }, stop: timer.stop };
}
