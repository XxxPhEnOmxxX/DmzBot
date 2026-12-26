// A group's team memory (2026-12-13-11 F6b): what its own bots remember together. Who manages team memory sees it, as
// with any team memory; for anyone else the server refuses it and nothing is shown.
import { useEffect, useState } from "react";

import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TeamMemoryDialog } from "@/components/TeamMemoryDialog";
import { t } from "@/lib/i18n";
import { loadGroupMemory } from "@/lib/org-api";

const button = "ui-button ui-button-md rounded-full";

export function GroupMemory({ unitId, name }: { unitId: string; name: string }) {
  const [may, setMay] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { void loadGroupMemory(unitId).then((result) => setMay(result.ok)); }, [unitId]);
  if (!may) return null;
  return (
    <SettingsGroup label={t("org.memoryTitle")} block="group-memory" footnote={t("org.memoryHint")}>
      <SettingsRows>
        <div className="px-4 py-3">
          <button type="button" data-group-memory className={button} onClick={() => setOpen(true)}>{t("org.memoryOpen")}</button>
        </div>
      </SettingsRows>
      {open && <TeamMemoryDialog section="" unit={unitId} label={name} onClose={() => setOpen(false)} />}
    </SettingsGroup>
  );
}
