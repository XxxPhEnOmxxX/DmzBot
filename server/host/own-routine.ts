// Server mode: whose own connections a routine's run may use (2026-12-17-21). Security invariant: only a routine of
// that person's own, made on screen or in their private chat, running in a private chat of theirs, fired by the schedule
// or by them, while they may still run it. Every answer is read when asked, from the server's own records.
import type { Routine, RoutineRun } from "../routines.ts";

export interface OwnRoutineDeps {
  run(runId: string): RoutineRun | undefined;
  /** The routine as it is now; a webhook or app trigger is none. */
  routine(routineId: string): Routine | undefined;
  /** Why its author may not run it now (host/automation-authority.ts). */
  blocked(routine: Routine): unknown;
  /** The person a conversation is private to, else null. */
  privateTo(threadId: string): string | null;
}

export function createOwnRoutine(deps: OwnRoutineDeps) {
  const private_ = (author: string, threadId: string) => deps.privateTo(threadId) === author;
  /** The author of a routine that is theirs to use their connections with, or null. `firedBy`: who pressed Run now;
   * absent on the schedule. */
  const ofRoutine = (routine: Routine | undefined, firedBy?: string): string | null => {
    const author = routine?.createdBy;
    if (!routine || !author || routine.groupId || deps.blocked(routine) || (firedBy !== undefined && firedBy !== author)) return null;
    return !routine.sourceThreadId || private_(author, routine.sourceThreadId) ? author : null;
  };
  /** The author for one run of it, or null. `threadId`: the conversation asking, when it must be the run's own. */
  const ofRun = (runId: string, threadId?: string): string | null => {
    const run = deps.run(runId);
    if (!run?.threadId || (threadId !== undefined && threadId !== run.threadId) || run.webhookId || run.triggerSource === "webhook" || run.groupId) return null;
    const author = ofRoutine(deps.routine(run.routineId), run.manual ? run.firedBy ?? "" : undefined);
    return author && private_(author, run.threadId) ? author : null;
  };
  return Object.assign(ofRun, { ofRoutine });
}
