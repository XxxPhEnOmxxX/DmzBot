// Who is handing work to whom right now (2026-12-27-86): it changes by the second, so it is polled apart from the
// structure, and only with the map in sight.
import { useEffect, useRef, useState } from "react";

import { EMPTY_TEAM_MAP_SNAPSHOT, type TeamMapSnapshot } from "@/lib/team-map";
import { api, snapshotArrays } from "@/state/api";

const POLL_MS = 3_000, GIVE_UP_MS = 30_000;

/** The last answer, the same object while nothing changes; one that fails keeps it. */
export function useMapActivity(shown: boolean): TeamMapSnapshot {
  const [activity, setActivity] = useState(EMPTY_TEAM_MAP_SNAPSHOT);
  const held = useRef(activity);
  useEffect(() => {
    if (!shown) return;
    const left = new AbortController();
    let asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      try {
        // In the background, a page out of sight sends nothing until it shows again.
        const next = snapshotArrays(await api<TeamMapSnapshot>("/api/team-map", { background: true, signal: left.signal, timeoutMs: GIVE_UP_MS }), "collaborations", "queued", "running");
        if (left.signal.aborted || JSON.stringify(next) === JSON.stringify(held.current)) return;
        held.current = next;
        setActivity(next);
      } catch {} finally { asking = false; }
    };
    void ask();
    const timer = setInterval(() => void ask(), POLL_MS);
    return () => { left.abort(); clearInterval(timer); };
  }, [shown]);
  return activity;
}
