// Saving a group as a team template (2026-12-13-11 F6b): the bots of the group itself, without its context or people.
// Shown to who manages every bot, as a department's is; the server refuses anyone else.
import { useState } from "react";

import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { ShareTemplateDialog } from "@/components/ShareTemplateDialog";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";

const button = "ui-button ui-button-md rounded-full";

export function GroupTemplate({ unitId, name }: { unitId: string; name: string }) {
  const [open, setOpen] = useState(false);
  if (useCan("bots.manage") !== true) return null;
  return (
    <SettingsGroup label={t("org.templateTitle")} block="group-template" footnote={t("org.templateHint")}>
      <SettingsRows>
        <div className="px-4 py-3">
          <button type="button" data-group-template className={button} onClick={() => setOpen(true)}>{t("org.templateSave")}</button>
        </div>
      </SettingsRows>
      {open && <ShareTemplateDialog target={{ group: unitId, name }} onClose={() => setOpen(false)} />}
    </SettingsGroup>
  );
}
