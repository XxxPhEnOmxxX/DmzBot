/** Pausing or deleting a routine ends its runs that have not started, and those waiting for the person, whose turns end too. */
import type { RoutineManagerOptions, RoutineRun } from "./routines.ts";

const WAITED = { paused: "The routine was paused while this run waited for you", deleted: "The routine was deleted while this run waited for you" };
/** It waited for the person when they paused or deleted its routine. */
export const stoppedWithRoutine = ({ error }: Pick<RoutineRun, "error">): boolean => error === WAITED.paused || error === WAITED.deleted;

/** Cancels this routine's queued and waiting runs; returns them all, and the waiting ones apart. */
export function cancelUnfinishedRuns(runs: readonly RoutineRun[], routineId: string, now: number, change: "paused" | "deleted") {
  const cancelled: RoutineRun[] = [];
  const waited: RoutineRun[] = [];
  for (const run of runs) {
    if (run.routineId !== routineId || (run.status !== "queued" && run.status !== "waiting")) continue;
    if (run.status === "waiting") {
      run.error = WAITED[change];
      if (run.target === "room-goal") run.goalStatus = "stopped";
      waited.push(run);
    } else if (change === "paused") run.error = "The routine was paused before this run started";
    run.status = "cancelled";
    run.attention = undefined;
    run.finishedAt = now;
    cancelled.push(run);
  }
  return { cancelled, waited };
}

/** Cancels the runs of a routine, webhook, app event or channel that are at work or waiting, and returns them. */
export function cancelStartedRuns(runs: readonly RoutineRun[], routineId: string, now: number) {
  const stopped = runs.filter((run) => run.routineId === routineId && (run.status === "running" || run.status === "waiting"));
  for (const run of stopped) {
    run.error = "Stopped because the person it runs for may no longer run it";
    if (run.target === "room-goal") run.goalStatus = "stopped";
    run.status = "cancelled";
    run.attention = undefined;
    run.finishedAt = now;
  }
  return stopped;
}

/** Ends the turns of runs that stopped while their bot or room worked or waited, so their open cards stop and nothing shows them waiting. A turn the person started in that conversation is theirs and keeps going. */
export function interruptRunTurns(runs: readonly RoutineRun[], options: Pick<RoutineManagerOptions, "interruptTurn" | "interruptGoal" | "personTurn">) {
  for (const run of runs) {
    if (run.threadId && run.target === "room-goal") void options.interruptGoal?.(run.groupId, run.threadId).catch(() => {});
    else if (run.threadId && !options.personTurn?.(run.threadId)) void options.interruptTurn?.(run.botId, run.threadId).catch(() => {});
  }
}
