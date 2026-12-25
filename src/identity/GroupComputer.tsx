// A group's computer (2026-12-13-11 F6b): the bots of the group itself use it when they work on "Auto". Who may assign
// team computers sees it; for anyone else the server refuses and nothing is shown.
import { useCallback, useEffect, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { assignGroupComputer, loadTeamComputers, orgErrorText } from "@/lib/org-api";
import type { TeamComputer } from "../../shared/team-computer";

const button = "ui-button ui-button-md rounded-full";

export function GroupComputer({ unitId }: { unitId: string }) {
  const [computers, setComputers] = useState<TeamComputer[]>([]);
  const [chosen, setChosen] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await loadTeamComputers();
    setComputers(result.ok ? result.data.computers ?? [] : []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const assign = async (id: string, to: { unit: string } | { section: null }) => {
    setBusy(true);
    setError(null);
    const result = await assignGroupComputer(id, to);
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    setChosen("");
    await load();
  };

  const own = computers.find((computer) => computer.unit === unitId);
  const free = computers.filter((computer) => computer.section === null && !computer.unit);
  if (!own && !free.length) return null;
  return (
    <SettingsGroup label={t("org.computerTitle")} block="group-computer" footnote={t("org.computerHint")}>
      <SettingsRows>
        {error && <p role="alert" className="px-4 py-3 text-[13px] text-danger">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          {own ? <>
            <span dir="auto" className="min-w-0 break-words text-[13px] text-ink">{own.name}</span>
            <button type="button" className={button} disabled={busy} onClick={() => void assign(own.id, { section: null })}>{t("canvasComputers.unassign")}</button>
          </> : <>
            <Select aria-label={t("org.computerChoose")} value={chosen} onChange={(event) => setChosen(event.target.value)}>
              <option value="">{t("org.computerChoose")}</option>
              {free.map((computer) => <option key={computer.id} value={computer.id}>{computer.name}</option>)}
            </Select>
            <button type="button" className={button} disabled={busy || !chosen} onClick={() => setAsking(true)}>{t("canvasComputers.assign")}</button>
          </>}
        </div>
      </SettingsRows>
      <ConfirmDialog open={asking} tone="neutral" title={t("org.computerAssignTitle", { name: free.find((computer) => computer.id === chosen)?.name ?? "" })}
        body={t("org.computerAssignBody")} confirmLabel={t("canvasComputers.assign")}
        onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); void assign(chosen, { unit: unitId }); }} />
    </SettingsGroup>
  );
}
