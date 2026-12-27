// How routines are paused and resumed for want of authority (host/automation-authority.ts).
import type { AutomationPause } from "../shared/routines.ts";
import { differs, type AutomationAuthority, type AutomationSource, type Editor } from "./host/automation-authority.ts";
import { routineBots } from "./routine-lanes.ts";
import { cancelUnfinishedRuns } from "./routine-stops.ts";
import type { Routine, RoutineInput, RoutineManager, RoutineRun } from "./routines.ts";

export function routineSource(manager: RoutineManager): AutomationSource {
  return {
    kind: "routine",
    list: () => manager.listRoutines(),
    pause: (id, reason) => manager.pauseForAuthority(id, reason),
    resume: (id) => manager.pauseForAuthority(id, undefined),
    cancelQueued: (id) => {
      if (manager.listRuns().some((run) => run.routineId === id && (run.status === "queued" || run.status === "waiting"))) manager.pauseForAuthority(id, undefined);
    },
    stopRunning: (id) => manager.stopForAuthority(id),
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

/** What a routine does: changing any of it takes its author, or someone who may take it over. */
const BEHAVIOUR = ["prompt", "target", "botId", "botIds", "groupId", "runOn", "useLentComputer", "schedule", "durationMinutes", "timeoutMinutes",
  "attachments", "continuity", "sameConversation", "modelSelection", "overlap", "runOnStartup", "checks", "accounts", "script", "access", "deliver", "computer"];

/** What an edit does to the routine's author; throws when this editor may not make it. */
export function routineClaim(authority: AutomationAuthority | undefined, routine: Routine, clean: Pick<Routine, "botId" | "botIds"> & { enabled?: boolean },
  patch: Partial<RoutineInput>, by: Editor | undefined): ReturnType<AutomationAuthority["editing"]> | undefined {
  if (!authority) return undefined;
  // A script absent from the patch is removed, so it counts too. The results chat only counts when a person picks it.
  const keys = BEHAVIOUR.filter((key) => key === "script" || Object.hasOwn(patch, key));
  const changed = differs(routine, clean, keys) || (Boolean(by) && patch.resultsThreadId !== undefined && differs(routine, patch, ["resultsThreadId"]));
  return authority.editing("routine", routine, { botIds: [...routineBots(routine), ...routineBots(clean as Routine)], changed, enabled: patch.enabled }, by);
}
