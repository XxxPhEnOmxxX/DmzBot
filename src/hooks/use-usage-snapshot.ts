import { useEffect, useRef } from "react";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { useCan } from "@/lib/use-permission";
import { sendDailySnapshot, SNAPSHOT_CHECK_MS, snapshotReady, type UsageSources } from "@/lib/usage-snapshot";
import { api } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useStoreSelector } from "@/state/store-select";

function browserSources(): UsageSources {
  return {
    // Background reads: the daily snapshot is nobody using a Cloud home (src/state/api.ts).
    request: (path) => api(path, { background: true }),
    connectedApps: () => preloadConnectedApps(false, true),
    companion: null,
    platform: navigator.userAgent.includes("Electron") ? "desktop" : "browser",
    remoteClient: false,
  };
}

/** The owner's daily usage snapshot: checked once the app is ready, then hourly, and sent at most once per UTC day. */
export function useUsageSnapshot(): void {
  const owner = useCan("usage.manage");
  const store = useStoreRef();
  const latest = useRef(store);
  latest.current = store;
  const ready = useStoreSelector(
    (state) => owner === true && snapshotReady(state, true),
  );
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      const state = latest.current.state();
      void sendDailySnapshot(state, browserSources());
    };
    const checkWhenVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      check();
    };
    check();
    const timer = setInterval(checkWhenVisible, SNAPSHOT_CHECK_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ready]);
}
