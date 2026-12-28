// A run that waits for its responsible (ADR 0021): it stays "waiting" while a question of its is open, and once all are
// settled it goes on in its own conversation with one line saying what each answer was.
// Security invariants: nothing runs from here; the call is asked again and the mandate decides it (mandate.ts). Answers
// are told from what is on disk, so a restart neither loses nor repeats one.
import type { MandateHost } from "./mandate.ts";
import type { PendingAction } from "./mandate-store.ts";

/** Only a pace: the answer stays on disk until a turn took it. */
const RETRY_MS = 60_000, BUSY_MS = 500;
const ACTIVE: ReadonlySet<string> = new Set(["running", "waiting"]);

export interface MandateWaitDeps {
  mandates: Pick<MandateHost, "pendings" | "told" | "drop" | "onSettled">;
  run(runId: string): { status: string; botId: string; threadId?: string } | undefined;
  busy(botId: string, threadId: string): boolean;
  /** A turn of this same run, in this conversation. */
  resume(botId: string, threadId: string, text: string): Promise<unknown>;
}

const about = (one: PendingAction) => `${one.tool}${one.target ? ` (${one.target})` : ""}`;
const LINES: Record<Exclude<PendingAction["state"], "waiting">, (one: PendingAction) => string> = {
  // The yes is for the call's own arguments, which are never kept (mandate-action.ts): the bot has them in its conversation.
  allowed: (one) => `The person responsible allowed ${one.tool}${one.target ? ` (label, shortened, not its arguments: ${one.target})` : ""}. Call it again now with exactly the arguments of your call that waited, each one in full; it goes through once.`,
  refused: (one) => `The person responsible said no to ${about(one)}. Do not try it again; go on without it.`,
  expired: (one) => `Nobody answered about ${about(one)} in time, so it was not done. Go on without it.`,
};

const APART = "If one call did several of these, call again with only what was allowed: a call that also has what was not allowed does nothing.";

export function createMandateWait(deps: MandateWaitDeps) {
  /** Questions an engine request is parked on: that turn hears the answer itself. */
  const claimed = new Set<string>();
  const starting = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const untold = () => deps.mandates.pendings().filter((one) => !one.page && !one.told && one.runId !== undefined);

  function later(ms: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => void sweep(), ms);
    timer.unref?.();
  }

  async function goOn(runId: string, questions: PendingAction[]): Promise<void> {
    const run = deps.run(runId);
    if (!run || (run.status !== "queued" && !ACTIVE.has(run.status))) {
      for (const one of questions) deps.mandates.drop(one.id);
      return;
    }
    // A run queued again asks again, and the mandate answers it from what is kept.
    if (run.status === "queued" || starting.has(runId) || questions.some((one) => one.state === "waiting" || claimed.has(one.id))) return;
    const { botId, threadId } = questions[0]!;
    if (deps.busy(botId, threadId)) return later(BUSY_MS);
    const allowed = questions.filter(({ state }) => state === "allowed").length, mixed = allowed > 0 && allowed < questions.length;
    starting.add(runId);
    try {
      await deps.resume(botId, threadId, [...questions.map((one) => LINES[one.state as keyof typeof LINES](one)), ...(mixed ? [APART] : [])].join("\n"));
      for (const one of questions) deps.mandates.told(one.id);
    } catch (error) {
      console.error("[mandate] Could not go on after an answer; trying again.", error instanceof Error ? error.message : error);
      later(RETRY_MS);
    } finally {
      starting.delete(runId);
    }
  }

  async function sweep(): Promise<void> {
    const byRun = new Map<string, PendingAction[]>();
    for (const one of untold()) byRun.set(one.runId!, [...(byRun.get(one.runId!) ?? []), one]);
    await Promise.all([...byRun].map(([runId, questions]) => goOn(runId, questions)));
  }

  /** After whoever is changing things now is done with them. */
  const soon = () => later(0);
  deps.mandates.onSettled(soon);

  return {
    sweep,
    soon,
    holds: (run: { id: string }): boolean => untold().some((one) => one.runId === run.id),
    /** An engine request is parked on this question; call what it returns once it was answered or given up. */
    claim(pendingId: string): () => void {
      claimed.add(pendingId);
      return () => { claimed.delete(pendingId); };
    },
  };
}

export type MandateWait = ReturnType<typeof createMandateWait>;
