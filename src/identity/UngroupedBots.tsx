// Settings → Groups: what bots in no group read, the server's General instructions and memory.
import { useState } from "react";

import { Layer } from "@/components/Layer";
import { GeneralContextDialog } from "@/components/GeneralContextDialog";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TeamMemoryDialog } from "@/components/TeamMemoryDialog";
import { t } from "@/lib/i18n";

export function UngroupedBots() {
  const [open, setOpen] = useState<"instructions" | "memory" | null>(null);
  const label = t("teamSettings.general"), close = () => setOpen(null);
  return (
    <SettingsGroup label={t("org.ungrouped")} block="group-none">
      <SettingsRows>
        <div className="flex flex-wrap gap-2 px-4 py-3">
          <button type="button" className="ui-button ui-button-md rounded-full" onClick={() => setOpen("instructions")}>
            {t("team.instructionsEdit", { name: label })}
          </button>
          <button type="button" className="ui-button ui-button-md rounded-full" onClick={() => setOpen("memory")}>
            {t("org.ungroupedMemory")}
          </button>
        </div>
      </SettingsRows>
      {open && (
        <Layer modal>
          {open === "instructions"
            ? <GeneralContextDialog section="" label={label} onClose={close} />
            : <TeamMemoryDialog section="" label={label} onClose={close} />}
        </Layer>
      )}
    </SettingsGroup>
  );
}
