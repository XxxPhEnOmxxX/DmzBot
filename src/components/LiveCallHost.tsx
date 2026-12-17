import { useCallback, useEffect, useRef } from "react";
import { useReportCallPresence } from "@/lib/call-presence";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { endLiveCallWithoutTarget, handleLiveCallKey, onLiveStreamConnected, onServerCall, useLiveMedia } from "@/lib/live-call-media";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";

/** Runs `gone` when a call's bot or conversation was in this window and no longer is (deleted, or access withdrawn).
 * One never seen here is left alone: the bots may not have loaded yet. */
function useWhenTargetLeaves(target: { botId: string | null; threadId: string | null } | null, gone: (botId: string, threadId: string) => void): void {
  const botId = target?.botId ?? null;
  const threadId = target?.threadId ?? null;
  const there = useStoreSelector((state) => state.bots.some((bot) =>
    bot.id === botId && (bot.threadId === threadId || !bot.tasks || bot.tasks.some((task) => task.threadId === threadId))));
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!botId || !threadId) return;
    const key = `${botId}/${threadId}`;
    if (there) seen.current.add(key);
    else if (seen.current.has(key)) gone(botId, threadId);
  }, [botId, threadId, there, target, gone]);
}

export function LiveCallHost() {
  const liveCall = useStoreSelector((state) => state.liveCall);
  const connected = useStoreSelector((state) => state.connected);
  useReportCallPresence();
  const media = useLiveMedia();
  const dispatch = useStoreDispatch();
  const freeLine = useCallback(() => dispatch({ type: "liveCall", call: null }), [dispatch]);
  useWhenTargetLeaves(media, endLiveCallWithoutTarget);
  // The line this window shows as busy, on this device or another one, is that of a call that no longer has a place.
  useWhenTargetLeaves(liveCall?.status === "ended" ? null : liveCall, freeLine);
  useEffect(() => onServerCall(liveCall), [liveCall]);
  useEffect(() => onLiveStreamConnected(connected), [connected]);
  useEffect(() => {
    const isMac = isMacPlatform();
    const onKey = (event: KeyboardEvent) => {
      if (handleLiveCallKey(event, isMac)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
