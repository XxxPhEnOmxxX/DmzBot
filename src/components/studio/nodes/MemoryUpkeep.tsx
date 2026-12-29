import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Ban, Gauge } from "lucide-react";
import type { StudioPreview } from "../../../../shared/studio";
import { roomMemoryCaptureEnabled } from "@/lib/feature-flags";
import { activeLocale, t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { noticedCount, tidyMemoryNow } from "@/lib/memory";
import { localizedRelativeTime } from "@/lib/relative-time";
import { useCan } from "@/lib/use-permission";
import { api } from "@/state/api";
import type { Bot, ConfigStatus } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { MemoryModelSetting } from "../../bot-settings/MemoryModelSetting";
import { localizedTidySummary } from "../../bot-settings/MemoryJournalList";
import { useMemoryUpkeepStatus } from "../../bot-settings/use-memory-upkeep-status";
import { Switch } from "../../SettingsPrimitives";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import type { useBotField } from "../open/use-bot-field";
import { reasonText } from "../use-studio-changes";

type Field = ReturnType<typeof useBotField>;

/** Something on or off. Who may not change it reads how it is, and why. */
export function MemorySwitch({ part, label, help, on, why, held, busy = false, onChange, below, children }: {
  part: string;
  label: string;
  help?: string;
  on: boolean;
  /** The code of why this person may not. */
  why?: string;
  /** Why nobody may just now. */
  held?: string;
  busy?: boolean;
  onChange: (on: boolean) => void;
  below?: ReactNode;
  children?: ReactNode;
}) {
  const note = why ? reasonText(why) : held;
  return <div data-memory-part={part} className="px-3 py-2">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium leading-[18px]">{label}</div>
        {help && <p className="text-[12px] leading-4 text-ink-secondary">{help}</p>}
        {note && <p className="mt-0.5 flex items-start gap-1.5 text-[12px] leading-4 text-ink-secondary"><Ban size={12} aria-hidden className="mt-0.5 shrink-0" />{note}</p>}
      </div>
      {why ? <span className="shrink-0 text-[12px] leading-[18px] text-ink-secondary">{t(on ? "botPanel.on" : "botPanel.off")}</span>
        : <Switch compact checked={on} aria-label={label} aria-disabled={held !== undefined || busy || undefined} onClick={() => { if (held === undefined && !busy) onChange(!on); }} className="mt-0.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:before:absolute touch:before:-inset-3" />}
    </div>
    {children}
    {below}
  </div>;
}

const setRooms = (on: boolean) => api<ConfigStatus>("/api/config", { method: "PATCH", body: JSON.stringify({ features: { roomMemoryCapture: on } }) });

/** Learning from group chats, which is one choice for every bot: turning it on is shown first. */
function RoomsSwitch({ field: { write, saving, below, clear }, hold, note }: { field: Field; hold: () => () => void; note?: string }) {
  const on = useStoreSelector((state) => roomMemoryCaptureEnabled(state.config)), dispatch = useStoreDispatch(), may = useCan("server.manage") !== false, [asking, setAsking] = useState(false);
  useEffect(() => (asking ? hold() : undefined), [asking, hold]);
  const put = async (to: boolean) => {
    await write({
      field: "config:roomMemoryCapture", to, read: async () => roomMemoryCaptureEnabled(await api<ConfigStatus>("/api/config")),
      write: async (next) => { const config = await setRooms(next); dispatch({ type: "configStatus", config }); return roomMemoryCaptureEnabled(config); },
    }, { at: "rooms", said: t(to ? "studio.memory.roomsOn" : "studio.memory.roomsOff") });
    setAsking(false);
  };
  const preview: StudioPreview = { mark: "", confirm: true, lines: [t("memory.learnFromRooms.subtitle")], shown: [], gains: [], losses: [], hidden: false, undoable: true };
  return <MemorySwitch part="rooms" label={t("memory.learnFromRooms.title")} help={t("studio.memory.everyBot")} on={on} why={may ? undefined : "server.manage"} busy={saving("rooms")}
    onChange={(to) => { clear("rooms"); if (to) setAsking(true); else void put(false); }} below={!asking && below("rooms")}>
    {note && <p className="mt-0.5 text-[12px] leading-4 text-ink-secondary">{note}</p>}
    {asking && <InlinePreview title={t("studio.memory.roomsAsk")} preview={preview} sending={saving("rooms")} onApply={() => void put(true)} onCancel={() => setAsking(false)} />}
  </MemorySwitch>;
}

/** Whether what the bot loads each turn is too much, by the server's count. */
function useHeavy(bot: string, active: boolean, stamp: string): boolean {
  const [heavy, setHeavy] = useState(false);
  useEffect(() => {
    if (!active) { setHeavy(false); return; }
    let left = false;
    api<{ heavy?: boolean }>(`/api/bots/${encodeURIComponent(bot)}/system-prompt`).then((read) => { if (!left) setHeavy(read.heavy === true); }, () => {});
    return () => { left = true; };
  }, [bot, active, stamp]);
  return heavy;
}

/** How the memory is kept in order and what it learns from. `setsUp`: the bot's owner, or who manages it. */
export function MemoryUpkeep({ bot, setsUp, field, hold, stamp, onChanged }: { bot: Bot; setsUp: boolean; field: Field; hold: () => () => void; stamp: string; onChanged: () => void }) {
  const { save, saving, below } = field, advanced = useAdvancedMode(), on = bot.memoryUpkeep !== false, runs = setsUp && on;
  const upkeep = useMemoryUpkeepStatus(bot, runs), { status, reload } = upkeep, heavy = useHeavy(bot.id, runs, stamp);
  const [tidying, setTidying] = useState(false), [said, setSaid] = useState<{ text: string; failed?: boolean } | null>(null), done = useCallback(() => setSaid(null), []);
  const tidy = async () => {
    setTidying(true); setSaid(null);
    try {
      const { report } = await tidyMemoryNow(bot.id);
      setSaid({ text: `${localizedTidySummary(report)}.${report.note ? ` ${report.note}` : ""}` });
      void reload();
      onChanged();
    } catch (cause) { setSaid({ text: cause instanceof Error ? cause.message : String(cause), failed: true }); } finally { setTidying(false); }
  };
  const noticed = noticedCount(status?.lastCapture), ago = (at: number) => localizedRelativeTime(at, activeLocale());
  const last = status && [
    status.lastTidy ? t("memory.upkeep.lastTidy", { time: ago(status.lastTidy.at), summary: localizedTidySummary(status.lastTidy).toLowerCase() }) : t("memory.upkeep.notTidied"),
    ...(status.lastCapture && noticed ? [t(noticed === 1 ? "memory.upkeep.lastNoticed.one" : "memory.upkeep.lastNoticed.many", { count: noticed, time: ago(status.lastCapture.at) })] : []),
  ].join(" ");
  const noModel = status !== null && !status.modelSteps;
  const rows = <>
    {setsUp && <MemorySwitch part="upkeep" label={t("memory.upkeep.title")} help={t("studio.memory.upkeep")} on={on} busy={saving("upkeep")} below={below("upkeep")}
      onChange={(memoryUpkeep) => void save({ memoryUpkeep }, { at: "upkeep", said: t("common.saved"), absent: { memoryUpkeep: true } })}>
      {on && <>
        {noModel && <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("memory.upkeep.noModelSteps")}</p>}
        {last && <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{last}</p>}
        <button type="button" className="ui-button ui-button-sm mt-2" disabled={tidying} onClick={() => void tidy()}>{t(tidying ? "memory.upkeep.tidying" : "memory.upkeep.tidyNow")}</button>
        {said && <FieldNotice text={said.text} failed={said.failed} onDone={done} />}
      </>}
    </MemorySwitch>}
    {runs && advanced && (status?.memoryModel || upkeep.readError !== null) && <div data-memory-part="model" className="-mx-1"><MemoryModelSetting bot={bot} upkeep={upkeep} /></div>}
    {on && advanced && <MemorySwitch part="about-me" label={t("memory.learnAboutMe.title")} help={t("memory.learnAboutMe.subtitle")} on={bot.memoryLearnAboutMe !== false} why={setsUp ? undefined : "manages-bot"} busy={saving("about-me")} below={below("about-me")}
      onChange={(memoryLearnAboutMe) => void save({ memoryLearnAboutMe }, { at: "about-me", said: t("common.saved"), absent: { memoryLearnAboutMe: true } })} />}
    {on && <RoomsSwitch field={field} hold={hold} note={noModel ? t("memory.learnFromRooms.noModelSteps") : undefined} />}
  </>;
  // Folded for who has files under it.
  return setsUp ? <>
    {heavy && <p data-memory-part="heavy" className="flex items-start gap-1.5 px-3 pb-2 text-[12px] leading-4 text-warning"><Gauge size={12} aria-hidden className="mt-0.5 shrink-0" />{t("botPanel.heavy")}</p>}
    <details data-memory-part="care" className="border-t border-hairline">
      <summary className="cursor-pointer px-3 py-2 text-[13px] leading-[18px] touch:py-3">{t("studio.memory.care")}</summary>
      {rows}
    </details>
  </> : rows;
}
