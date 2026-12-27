import { api, snapshotArrays } from "./api";
import { ROUTINE_RUNS_WINDOW_MS } from "./routine-runs";
import { useStoreDispatch } from "./store-select";

/** Reads the routines now, for a Try again after a failed read; the store keeps retrying by itself meanwhile. */
export function useReloadRoutines(): () => void {
  const dispatch = useStoreDispatch();
  return () => {
    const since = Date.now() - ROUTINE_RUNS_WINDOW_MS;
    api(`/api/routines?since=${since}`)
      .then((answer) => {
        const { routines, runs } = snapshotArrays(answer, "routines", "runs");
        dispatch({ type: "routinesHydrated", routines, runs, since, runLimits: answer.runLimits });
      })
      // The failure stays on screen.
      .catch(() => {});
  };
}

export function useReloadWebhooks(): () => void {
  const dispatch = useStoreDispatch();
  return () => {
    api("/api/webhooks")
      .then((answer) => {
        const { webhooks, attempts, ingress } = snapshotArrays(answer, "webhooks");
        dispatch({ type: "webhooksHydrated", webhooks, attempts: attempts ?? [], ingress });
      })
      .catch(() => {});
  };
}
