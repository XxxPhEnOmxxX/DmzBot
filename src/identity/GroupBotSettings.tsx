// The approval level or model of every bot already in the group (2026-12-13-11 R7), one bot at a time through each bot's
// own request. New bots take the group's defaults instead (GroupDefaults).
import { useState } from "react";

import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TeamSettingsDialog } from "@/components/lazy-screens";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";

export function GroupBotSettings({ unitId, name }: { unitId: string; name: string }) {
  const [open, setOpen] = useState(false);
  if (useCan("bots.manage") !== true) return null;
  return (
    <SettingsGroup label={t("org.botSettingsTitle")} block="group-bot-settings" footnote={t("org.botSettingsHint")}>
      <SettingsRows>
        <div className="px-4 py-3">
          <button type="button" data-group-bot-settings className="ui-button ui-button-md rounded-full" onClick={() => setOpen(true)}>{t("teamSettings.menu")}</button>
        </div>
      </SettingsRows>
      {open && <TeamSettingsDialog team={{ unitId, name }} onClose={() => setOpen(false)} />}
    </SettingsGroup>
  );
}
