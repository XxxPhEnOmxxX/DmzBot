// What a bot has and what it is missing (GET /api/bots/:id/connections), read again when the organisation changes.
import { useCallback, useEffect, useRef, useState } from "react";
import type { BotConnectionsView } from "../../../shared/bot-connections";
import { listenLiveFrames } from "@/lib/live-events";
import { api } from "@/state/api";

export type BotConnectionsRead = BotConnectionsView | "failed" | null;

/** Null while the first read is on its way, or with `on` off; `failed` when none has come. `stamp`: what of the bot, when
 * it changes, asks for another read. */
export function useBotConnections(botId: string, on: boolean, stamp: string) {
  const [read, setRead] = useState<{ bot: string; answer: BotConnectionsRead }>({ bot: botId, answer: null });
  const asked = useRef(0);
  const reload = useCallback(() => {
    const mine = ++asked.current;
    api<BotConnectionsView>(`/api/bots/${encodeURIComponent(botId)}/connections`).then(
      (answer) => { if (mine === asked.current) setRead({ bot: botId, answer }); },
      () => { if (mine === asked.current) setRead((had) => (had.bot === botId && had.answer && had.answer !== "failed" ? had : { bot: botId, answer: "failed" })); },
    );
  }, [botId]);
  useEffect(() => { if (on) reload(); }, [on, reload, stamp]);
  useEffect(() => {
    if (!on) return;
    return listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "studio") reload(); }, onMissedFrames: reload });
  }, [on, reload]);
  return { answer: on && read.bot === botId ? read.answer : null, reload };
}
