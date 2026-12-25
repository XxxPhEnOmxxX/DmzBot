import { Suspense, lazy, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Database, Loader2, X } from "lucide-react";

import { groupDisplayName } from "@/lib/group-name";
import { t } from "@/lib/i18n";
import { closeRoomData, type RoomData } from "@/lib/room-panel";
import type { Bot, Group } from "@/state/store";
import { sameItems, useStoreSelector } from "@/state/store-select";
import { buttonCls, roundButtonCls } from "../bot-panel/rows";
import { sidePanelCls } from "../bot-panel/side-panel";
import { Select } from "../Select";
import { useRoomDataBots } from "./room-data";

const DataPanel = lazy(() => import("../data/DataPanel").then((module) => ({ default: module.DataPanel })));

/** A room's data, one bot at a time, in the Room panel's place. It selects no conversation, so the room stays as it was. */
export function RoomDataPanel({ group, data, overlay = false }: { group: Group; data: RoomData; overlay?: boolean }) {
  const panelRef = useRef<HTMLElement>(null);
  const { bots: listed, error, retry } = useRoomDataBots(group);
  // Security: only the bots the server lists for this person in this room are read here.
  const bots = useStoreSelector(
    (state) => (listed ?? []).map((id) => state.bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot)),
    sameItems,
  );
  const [picked, setPicked] = useState<{ botId: string; requestId: number }>();
  const wanted = picked?.requestId === data.requestId ? picked.botId : data.botId;
  const bot = bots.find((candidate) => candidate.id === wanted) ?? bots[0];
  const requested = data.cardId && bot?.id === data.botId ? { id: data.cardId, requestId: data.requestId } : undefined;

  useEffect(() => { panelRef.current?.focus(); }, [data.requestId]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    closeRoomData();
  };

  const loading = <p role="status" className="flex items-center justify-center gap-2 py-10 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("data.loading")}</p>;
  return (
    <aside ref={panelRef} role="dialog" aria-labelledby="room-data-title" tabIndex={-1} data-room-data onKeyDown={onKeyDown} className={sidePanelCls(overlay, "room")}>
      <div className="flex h-[52px] shrink-0 items-center gap-2 px-3.5">
        <h2 id="room-data-title" className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
          {t("room.panel.data")}<span className="ml-2 text-[13px] font-normal text-ink-secondary">{groupDisplayName(group)}</span>
        </h2>
        <button type="button" data-room-data-close onClick={closeRoomData} aria-label={t("botSettings.simple.close")} className={roundButtonCls}>
          <X size={16} className="pointer-events-none" />
        </button>
      </div>
      {bot ? (
        <>
          <div className="shrink-0 px-3.5 pb-2">
            <Select size="sm" value={bot.id} onChange={(event) => setPicked({ botId: event.target.value, requestId: data.requestId })} aria-label={t("room.data.bot")} className="w-full">
              {bots.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </Select>
          </div>
          <Suspense fallback={loading}>
            <DataPanel key={bot.id} bot={{ ...bot, threadId: data.threadId }} requestedCard={requested} />
          </Suspense>
        </>
      ) : error !== undefined ? (
        <div className="flex flex-col items-start gap-3 px-3.5">
          <p role="alert" className="w-full rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">{t("data.loadFailed", { reason: error })}</p>
          <button type="button" data-room-data-retry onClick={retry} className={buttonCls}>{t("room.data.retry")}</button>
        </div>
      ) : listed === undefined ? loading : (
        <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <Database size={22} className="text-ink-secondary" aria-hidden="true" />
          <p className="text-[13px] text-ink-secondary">{t("room.data.empty")}</p>
        </div>
      )}
    </aside>
  );
}
