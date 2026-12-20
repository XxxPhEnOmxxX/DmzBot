import { useMemo } from "react";
import { t } from "@/lib/i18n";
import { appVersion } from "@/lib/app-links";
import { pageIsThisComputer } from "@/lib/companion-bridge";
import { savedStepsHere, skillsLibraryEnabled } from "@/lib/feature-flags";
export { useSettingsPlace, type PlaceKind, type SettingsPlace } from "./settings-place";
import { useAdvancedMode } from "@/lib/interface-mode";
import { effectivePermissions, type Permission } from "../../../shared/identity/permissions";
import { useIdentity } from "@/identity/use-identity";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStorageReport } from "@/lib/use-storage-report";
import { useStoreSelector } from "@/state/store-select";
import { workspacesAvailable } from "../WorkspacesSection";
import type { SettingsContext } from "./settings-index";

export function useSettingsContext(): SettingsContext {
  const config = useStoreSelector((state) => state.config);
  const advanced = useAdvancedMode();
  const admin = useOwnerOrAdmin() === true;
  const client = false;
  const cloud = config?.cloudHome === true;
  // The page is a browser's: no desktop bridge, so none of its places, organization or environments.
  const desktop = false;
  const here = pageIsThisComputer();
  const home = here;
  const placesShown = false;
  const organization = false;
  const environments = false;
  const installations = workspacesAvailable(config);
  const skills = skillsLibraryEnabled(config), savedSteps = savedStepsHere(config);
  const state = useIdentity();
  const identity = state.status === "server";
  const permissions = state.status === "server" ? state.me.permissions : null;
  const can = useMemo(() => {
    const held = permissions ? effectivePermissions(new Set(permissions)) : null;
    return (permission: Permission) => held ? held.has(permission) : admin;
  }, [permissions, admin]);
  const storage = useStorageReport({ enabled: can("server.manage") }).status === "ready";
  return useMemo(() => ({ desktop, here, home, cloud, client, admin, places: placesShown, organization, environments, installations, skills, advanced, storage, savedSteps, identity, can }),
    [desktop, here, home, cloud, client, admin, placesShown, organization, environments, installations, skills, advanced, storage, savedSteps, identity, can]);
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
