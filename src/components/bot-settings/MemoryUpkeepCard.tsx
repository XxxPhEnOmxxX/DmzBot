// How a bot's memory is kept in order.
import type { ReactNode } from "react";
import { noticedCount, type UpkeepStatus } from "@/lib/memory";
import { localizedRelativeTime } from "@/lib/relative-time";
import { activeLocale, t } from "@/lib/i18n";
import { Switch } from "../SettingsPrimitives";
import { buttonCls } from "./field";
import { localizedTidySummary } from "./MemoryJournalList";

export function MemoryUpkeepCard({
  enabled,
  status,
  tidying,
  onToggle,
  onTidy,
  rooms,
  aboutMe,
  model,
}: {
  enabled: boolean;
  status: UpkeepStatus | null;
  tidying: boolean;
  onToggle: () => void;
  onTidy: () => void;
  rooms?: { enabled: boolean; saving: boolean; error: string; onToggle: () => void };
  aboutMe?: { enabled: boolean; onToggle: () => void };
  model?: ReactNode;
}) {
  return (
    <div className="rounded-xl bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[15px] font-medium text-ink">{t("memory.upkeep.title")}</div>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{t("memory.upkeep.help")}</p>
        </div>
        <Switch checked={enabled} aria-label={t("memory.upkeep.title")} onClick={onToggle} />
      </div>
      {model}
      {enabled && rooms && (
        <div className="mt-3 flex items-start justify-between gap-3 border-t border-hairline/40 pt-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink">{t("memory.learnFromRooms.title")}</div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-secondary">{t("memory.learnFromRooms.subtitle")}</p>
            {status && !status.modelSteps && (
              <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{t("memory.learnFromRooms.noModelSteps")}</p>
            )}
            {rooms.error && <p role="alert" className="mt-1 text-[13px] text-danger">{rooms.error}</p>}
          </div>
          <Switch
            checked={rooms.enabled}
            aria-label={t("memory.learnFromRooms.title")}
            disabled={rooms.saving}
            onClick={rooms.onToggle}
            className="disabled:cursor-wait disabled:opacity-50"
          />
        </div>
      )}
      {enabled && aboutMe && (
        <div className="mt-3 flex items-start justify-between gap-3 border-t border-hairline/40 pt-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink">{t("memory.learnAboutMe.title")}</div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-secondary">{t("memory.learnAboutMe.subtitle")}</p>
          </div>
          <Switch checked={aboutMe.enabled} aria-label={t("memory.learnAboutMe.title")} onClick={aboutMe.onToggle} />
        </div>
      )}
      {enabled && status && !status.modelSteps && (
        <p className="mt-2 text-[13px] text-ink-secondary">{t("memory.upkeep.noModelSteps")}</p>
      )}
      {enabled && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={buttonCls} disabled={tidying} onClick={onTidy}>
            {tidying ? t("memory.upkeep.tidying") : t("memory.upkeep.tidyNow")}
          </button>
          <span className="text-[13px] text-ink-secondary">
            {status?.lastTidy ? t("memory.upkeep.lastTidy", { time: localizedRelativeTime(status.lastTidy.at, activeLocale()), summary: localizedTidySummary(status.lastTidy).toLowerCase() }) : t("memory.upkeep.notTidied")}
            {status?.lastCapture && noticedCount(status.lastCapture) ? ` ${t(noticedCount(status.lastCapture) === 1 ? "memory.upkeep.lastNoticed.one" : "memory.upkeep.lastNoticed.many", { count: noticedCount(status.lastCapture), time: localizedRelativeTime(status.lastCapture.at, activeLocale()) })}` : ""}
          </span>
        </div>
      )}
    </div>
  );
}
