import { useMemo } from "react";
import { t } from "@/lib/i18n";
import { appVersion } from "@/lib/app-links";
import { savedStepsHere, skillsLibraryEnabled } from "@/lib/feature-flags";
export { useSettingsPlace, type PlaceKind, type SettingsPlace } from "./settings-place";
import { useAdvancedMode } from "@/lib/interface-mode";
import { effectivePermissions, type Permission } from "../../../shared/identity/permissions";
import { useIdentity } from "@/identity/use-identity";
import { useStorageReport } from "@/lib/use-storage-report";
import { useStoreSelector } from "@/state/store-select";
import { workspacesAvailable } from "../WorkspacesSection";
import type { SettingsContext } from "./settings-index";

export function useSettingsContext(): SettingsContext {
  const config = useStoreSelector((state) => state.config);
  const advanced = useAdvancedMode();
  const cloud = config?.cloudHome === true;
  const installations = workspacesAvailable(config);
  const skills = skillsLibraryEnabled(config), savedSteps = savedStepsHere(config);
  const state = useIdentity();
  // Pages and rows go by permission: until /me answers, `can` refuses every one.
  const permissions = state.status === "server" ? state.me.permissions : null;
  const can = useMemo(() => {
    const held = permissions ? effectivePermissions(new Set(permissions)) : null;
    return (permission: Permission) => held ? held.has(permission) : false;
  }, [permissions]);
  const storage = useStorageReport({ enabled: can("server.manage") }).status === "ready";
  return useMemo(() => ({ cloud, installations, skills, advanced, storage, savedSteps, can }),
    [cloud, installations, skills, advanced, storage, savedSteps, can]);
}

export interface OtherPlace {
  key: string;
  name: string;
  kind: "computer" | "server" | "cloud" | "team" | "account";
  color: string | null;
  open: () => void;
}

const NO_OTHER_PLACES: OtherPlace[] = [];

/** The person's other places: none in a browser, whose page is one place. */
export function useOtherPlaces(_page?: string): OtherPlace[] {
  return NO_OTHER_PLACES;
}

export const versionLine = (version = appVersion()): string => t("settings.overview.version", { version });
