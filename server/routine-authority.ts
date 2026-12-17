// How routines are paused and resumed for want of authority (host/automation-authority.ts).
import type { AutomationPause } from "../shared/routines.ts";
import type { AutomationSource } from "./host/automation-authority.ts";
import { cancelUnfinishedRuns } from "./routine-stops.ts";
import type { Routine, RoutineManager, RoutineRun } from "./routines.ts";

export function routineSource(manager: RoutineManager): AutomationSource {
  return {
    kind: "routine",
    list: () => manager.listRoutines(),
    pause: (id, reason) => manager.pauseForAuthority(id, reason),
    resume: (id) => manager.pauseForAuthority(id, undefined),
    cancelQueued: (id) => {
      if (manager.listRuns().some((run) => run.routineId === id && (run.status === "queued" || run.status === "waiting"))) manager.pauseForAuthority(id, undefined);
    },
    runs: () => manager.listRuns(),
  };
}

/** Changes the held routine and its runs; the caller saves. A one-time routine whose time passed stays off. */
export function holdRoutine(routine: Routine, runs: readonly RoutineRun[], reason: AutomationPause | undefined, now: number,
  next: (schedule: Routine["schedule"]) => number | null): ReturnType<typeof cancelUnfinishedRuns> | undefined {
  routine.updatedAt = Math.max(now, routine.updatedAt + 1);
  if (reason) {
    routine.pausedReason = reason;
  } else if (routine.pausedReason) {
    delete routine.pausedReason;
    const at = next(routine.schedule);
    routine.enabled = at !== null;
    routine.nextRunAt = at;
    return undefined;
  }
  routine.enabled = false;
  routine.nextRunAt = null;
  return cancelUnfinishedRuns(runs, routine.id, now, "paused");
}
