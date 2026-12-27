import { useCallback, useEffect, useState } from "react";

import type { RoutineRun } from "@/lib/routines";
import { api } from "./store";
import { useStoreDispatch, useStoreSelector } from "./store-select";

/** One read that can be asked again: `failed` while the last try of this `key` did not answer. */
function useRetriableRead(key: string | null, read: (live: () => boolean) => Promise<void>): { failed: boolean; retry: () => void } {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    setFailedKey(null);
    read(() => live).catch(() => { if (live) setFailedKey(key); });
    return () => { live = false; };
  }, [key, attempt]);
  return { failed: key !== null && failedKey === key, retry: useCallback(() => setAttempt((count) => count + 1), []) };
}

/** Loads the runs scheduled from `start` up to where the app's window begins, once a view shows dates before it. */
export function useRoutineRunsFrom(start: number): { loading: boolean; failed: boolean; retry: () => void } {
  const since = useStoreSelector((state) => state.routineRunsSince), dispatch = useStoreDispatch();
  const wanted = since !== null && start < since;
  const { failed, retry } = useRetriableRead(wanted ? `${start}:${since}` : null, async (live) => {
    const { runs } = await api(`/api/routines?from=${start}&to=${since}`);
    if (!Array.isArray(runs)) throw new Error("Invalid answer: runs is not a list");
    if (live()) dispatch({ type: "routineRunsLoaded", runs, from: start, to: since! });
  });
  return { loading: wanted && !failed, failed, retry };
}

/** The run that worked in this conversation; one older than the app's window is loaded when the thread is a run's. */
export function useThreadRoutineRun(botId: string, threadId: string): { run: RoutineRun | undefined; failed: boolean; retry: () => void } {
  const dispatch = useStoreDispatch();
  const run = useStoreSelector((state) => state.routineRuns.find((candidate) => candidate.target === "bot" && candidate.botId === botId && candidate.threadId === threadId));
  const missing = useStoreSelector((state) => !run && state.routineRunsSince !== null &&
    Boolean(state.bots.find((bot) => bot.id === botId)?.tasks?.some((task) => task.threadId === threadId && task.routineRunId)));
  const { failed, retry } = useRetriableRead(missing ? threadId : null, async (live) => {
    const { runs } = await api(`/api/routines?thread=${encodeURIComponent(threadId)}`);
    if (!Array.isArray(runs)) throw new Error("Invalid answer: runs is not a list");
    if (live() && runs.length) dispatch({ type: "routineRunsLoaded", runs });
  });
  return { run, failed, retry };
}
