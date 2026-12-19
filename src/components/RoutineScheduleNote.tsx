import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";

export type SchedulePlace = "cloud" | "server";

export function schedulePlace({ cloudHome }: { cloudHome: boolean }): SchedulePlace {
  return cloudHome ? "cloud" : "server";
}

export function RoutineScheduleNote() {
  const cloudHome = useStoreSelector((s) => s.config?.cloudHome === true);
  const place = schedulePlace({ cloudHome });
  return <p data-routine-schedule-note={place} className="text-[11px] leading-relaxed text-ink-secondary">
    {t(place === "cloud" ? "routines.scheduleNote.cloud" : "routines.scheduleNote.server")}
  </p>;
}
