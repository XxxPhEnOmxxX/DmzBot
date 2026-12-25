// The groups as an open screen keeps them: read again when the server says they changed, when a person changed (their
// name and state are in the view) and when the stream came back without what was missed. A burst is one read.
import { useEffect, useRef } from "react";

import { listenLiveFrames } from "@/lib/live-events";

const BURST_MS = 50;

export function useOrgChanges(reload: () => void): void {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { pending ??= setTimeout(() => { pending = undefined; latest.current(); }, BURST_MS); };
    const stop = listenLiveFrames({
      // `identity` is not in the shared frame union (src/identity/identity-events.ts reads it the same way).
      onFrame: (frame: { kind?: string; reason?: string }) => { if (frame.kind === "org" || (frame.kind === "identity" && frame.reason === "people")) soon(); },
      onMissedFrames: soon,
    });
    return () => { stop(); clearTimeout(pending); };
  }, []);
}
