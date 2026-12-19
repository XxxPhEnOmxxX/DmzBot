import { t } from "@/lib/i18n";
import { usePerPerson } from "@/state/per-person";
import { AdminOnly } from "../../AdminOnly";
import { CompanyBackupSettings } from "../../CompanyBackupSettings";
import { ImportSettings } from "../../ImportSettings";
import { ServerAppsImport } from "../../ServerAppsImport";
import { SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { WorkspaceBackupSettings } from "../../WorkspaceBackupSettings";

export function ImportExportPage() {
  // Server mode: every person brings their own AI apps in, and backups are made outside the app.
  if (usePerPerson()) {
    return <SettingsGroup label={t("settings.data.bringIn")} block="bring-in">
      <SettingsRows><ServerAppsImport /></SettingsRows>
    </SettingsGroup>;
  }
  return <AdminOnly permission="server.manage">
    <WorkspaceBackupSettings layout={({ importRow, exportRow }) => <>
      <SettingsGroup label={t("settings.data.bringIn")} block="bring-in">
        <ImportSettings>{importRow}</ImportSettings>
      </SettingsGroup>
      <SettingsGroup label={t("settings.data.takeOut")} block="take-out">
        <SettingsRows>{exportRow}</SettingsRows>
        <CompanyBackupSettings />
      </SettingsGroup>
    </>} />
  </AdminOnly>;
}
