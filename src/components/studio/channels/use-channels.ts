import { useCallback, useEffect, useState } from "react";
import { listenLiveFrames } from "@/lib/live-events";
import { api } from "@/state/api";
import type { MessengerView, PersonalPolicy } from "../../../../shared/messengers";

export interface ChannelList {
  channels: MessengerView[];
  policy: PersonalPolicy;
  /** Told only to who administers channels. */
  startsHeld?: boolean;
}

/** The channels this person sees, read again when the Studio says something changed; the last answer stays meanwhile. */
export function useChannels(enabled = true) {
  const [list, setList] = useState<ChannelList | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const again = useCallback(() => setTries((now) => now + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let left = false;
    api<ChannelList>("/api/messengers").then((read) => { if (!left) { setList(read); setFailed(false); } }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [enabled, tries]);
  useEffect(() => (enabled ? listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "studio") again(); }, onMissedFrames: again }) : undefined), [enabled, again]);
  return { list, failed, again };
}
