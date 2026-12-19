import { pageIsThisComputer } from "@/lib/companion-bridge";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";

export type PlaceKind = "computer" | "cloud" | "team" | "server";

export interface SettingsPlace {
  name: string;
  kind: PlaceKind;
  color: string | null;
  /** a renamed workspace of this computer's own draws its initials */
  named: boolean;
}

/** The place on screen as Settings names it: the same name as the rail and the title bar, This computer by default. */
export function useSettingsPlace(): SettingsPlace {
  const config = useStoreSelector((state) => state.config);
  const team = config?.team?.name;
  if (pageIsThisComputer()) {
    return { name: t("rail.thisComputer"), kind: "computer", color: null, named: false };
  }
  if (config?.cloudHome) {
    return { name: team || t("cloudSetup.myCloud"), kind: team ? "team" : "cloud", color: null, named: true };
  }
  const name = (typeof location === "undefined" ? "" : location.host) || t("rail.thisComputer");
  return { name, kind: "server", color: null, named: true };
}

