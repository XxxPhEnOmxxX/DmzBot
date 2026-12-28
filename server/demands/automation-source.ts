// What a demand knows of the run it came by: a routine's, a webhook's or a channel's notice. The run ends by its own rules
// and says so before its turn is stopped, so whether a person stopped it is read from the run and never from the turn.
import type { DemandRun } from "../../shared/demands.ts";
import type { Origin } from "../../shared/work-origin.ts";
import { stoppedWithRoutine } from "../routine-stops.ts";
import { RESPONSIBLE_WAIT } from "../routine-waits.ts";
import type { RoutineRun } from "../routines.ts";

export interface AutomationSourceDeps {
  /** The run at work or waiting in this conversation, or else its last one. */
  forThread(thread: string): RoutineRun | null;
}

/** A notice given to the queue again has another run, and is the same notice. */
const keyOf = (run: Pick<RoutineRun, "id" | "batchRef">): string => run.batchRef ?? run.id;
const live = ({ status }: RoutineRun): boolean => status === "running" || status === "waiting";

/** Whether the conversation was opened for this run alone. A channel's belongs to its subject. */
const opened = ({ target, batchRef, eventSource, sameConversation, threadId, sourceThreadId, resultsThreadId }: RoutineRun): boolean =>
  target === "bot" && batchRef === undefined && eventSource !== "wait" && sameConversation !== true && threadId !== undefined && threadId !== sourceThreadId && threadId !== resultsThreadId;

/** The server ended it: a question that expired, a limit, the next run in its place. A person's stop gives no reason, and
 * pausing or deleting the routine is a stop too. */
const byServer = (run: RoutineRun): boolean =>
  run.status === "failed" || run.status === "missed" || (run.status === "cancelled" && (run.endedBy === "server" || (run.error !== undefined && !stoppedWithRoutine(run))));

export function createAutomationSource({ forThread }: AutomationSourceDeps) {
  const found = (thread: string, key: string): RoutineRun | null => { const run = forThread(thread); return run && keyOf(run) === key ? run : null; };
  return {
    /** The run whose turn begins in this conversation. `automation`: whose turn it is, when that is known. The title is the
     * automation's own name: its prompt may hold what an event brought. */
    beginning(thread: string, automation: string | undefined, origin: Origin): { run: DemandRun; title: string } | null {
      if (automation === undefined && origin.kind === "person") return null;
      const run = forThread(thread);
      if (!run || !live(run) || (automation !== undefined && run.routineId !== automation)) return null;
      return { run: { id: keyOf(run), ...(opened(run) ? { thread } : {}), ...(run.unconfirmed ? { unconfirmed: true } : {}) }, title: run.routineName };
    },
    endedByServer(thread: string, key: string): boolean { const run = found(thread, key); return run !== null && byServer(run); },
    /** Its turn ended, and it waits for its responsible to allow something. */
    waitsForYes(thread: string, key: string): boolean { const run = found(thread, key); return run?.status === "waiting" && run.attention === RESPONSIBLE_WAIT; },
    /** What a person stopped, of a run that just changed. */
    stoppedByPerson: (run: RoutineRun): { thread: string; key: string } | null =>
      run.status === "cancelled" && run.threadId !== undefined && !byServer(run) ? { thread: run.threadId, key: keyOf(run) } : null,
  };
}

export type AutomationSource = ReturnType<typeof createAutomationSource>;
