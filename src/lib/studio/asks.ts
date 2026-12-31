// What the person's bots asked and that still waits for their yes, for the map (2026-12-27-91). Each is a card of a
// conversation: it is read by `GET /api/studio/asks` and answered by that card's own answer.
import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioAsk } from "../../../shared/studio-asks";
import { listenLiveFrames } from "@/lib/live-events";
import { api, ApiError } from "@/state/api";

/** How long what changed is gathered before the list is asked for again. */
const AGAIN_MS = 250;

export type AskAnswer =
  | { ok: true; outcome: string; error?: string; alreadySettled: boolean }
  | { ok: false; status: number; message: string };

export function useStudioAsks() {
  const [asks, setAsks] = useState<readonly StudioAsk[]>([]);
  const turn = useRef(0), here = useRef(true);
  const reload = useCallback(() => {
    const mine = ++turn.current;
    // A reading that fails keeps what is shown: the next change asks again.
    void api<{ asks?: StudioAsk[] }>("/api/studio/asks").then((read) => { if (here.current && mine === turn.current) setAsks(read.asks ?? []); }, () => {});
  }, []);

  useEffect(() => {
    here.current = true;
    reload();
    let burst: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { burst ??= setTimeout(() => { burst = undefined; reload(); }, AGAIN_MS); };
    const stop = listenLiveFrames({
      onFrame: (frame) => {
        if (frame.kind === "studio" || frame.kind === "org" || ((frame.kind === "message" || frame.kind === "message.patch") && (frame as { message?: { card?: unknown } }).message?.card)) soon();
      },
      onMissedFrames: soon,
    });
    return () => { here.current = false; stop(); clearTimeout(burst); };
  }, [reload]);

  const answer = useCallback(async ({ threadId, requestId }: StudioAsk, behavior: "allow" | "deny"): Promise<AskAnswer> => {
    try {
      const done = await api<{ outcome?: string; result?: { error?: string }; alreadySettled?: boolean }>(`/api/threads/${encodeURIComponent(threadId)}/respond`, { method: "POST", body: JSON.stringify({ requestId, behavior }) });
      return { ok: true, outcome: done.outcome ?? "", ...(done.result?.error ? { error: done.result.error } : {}), alreadySettled: done.alreadySettled === true };
    } catch (error) {
      return { ok: false, status: error instanceof ApiError ? error.status : 0, message: error instanceof Error ? error.message : "" };
    }
  }, []);

  return { asks, reload, answer };
}
