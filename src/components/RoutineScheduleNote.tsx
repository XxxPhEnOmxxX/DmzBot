import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { localDesktopPage } from "./onboarding/WelcomeGate";

export type SchedulePlace = "cloud" | "server" | "local";

export function schedulePlace({ cloudHome, local }: { cloudHome: boolean; local: boolean }): SchedulePlace {
  if (cloudHome) return "cloud";
  return local ? "local" : "server";
}

export function RoutineScheduleNote() {
  const cloudHome = useStoreSelector((s) => s.config?.cloudHome === true);
  const place = schedulePlace({ cloudHome, local: localDesktopPage() && window.ogb?.remoteClient?.active !== true });
  return <p data-routine-schedule-note={place} className="text-[11px] leading-relaxed text-ink-secondary">
    {t(place === "cloud" ? "routines.scheduleNote.cloud" : place === "server" ? "routines.scheduleNote.server" : "routines.scheduleNote.local")}
  </p>;
}
