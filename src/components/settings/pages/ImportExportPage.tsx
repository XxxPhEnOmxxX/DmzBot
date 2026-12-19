import { t } from "@/lib/i18n";
import { ServerAppsImport } from "../../ServerAppsImport";
import { SettingsGroup, SettingsRows } from "../../SettingsPrimitives";

/** Every person brings their own AI apps in; backups are made outside the app. */
export function ImportExportPage() {
  return <SettingsGroup label={t("settings.data.bringIn")} block="bring-in">
    <SettingsRows><ServerAppsImport /></SettingsRows>
  </SettingsGroup>;
}
