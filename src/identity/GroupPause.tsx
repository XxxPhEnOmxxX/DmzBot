// Pausing a group (2026-12-13-11 F6b): its bots, and those of the groups below it, take no new work until it is resumed.
// Shown to who manages the group; the server refuses everyone else.
import { useCallback, useEffect, useState } from "react";

import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { loadGroupPause, orgErrorText, saveGroupPause, type GroupPauseState } from "@/lib/org-api";

const button = "ui-button ui-button-md rounded-full";

export function GroupPause({ unitId }: { unitId: string }) {
  const [state, setState] = useState<GroupPauseState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    const result = await loadGroupPause(unitId);
    if (result.ok) setState(result.data); else setError(orgErrorText(result.refusal));
  }, [unitId]);
  useEffect(() => { void load(); }, [load]);

  const set = async (paused: boolean) => {
    setBusy(true);
    setError(null);
    const result = await saveGroupPause(unitId, paused);
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    await load();
  };

  return (
    <SettingsGroup label={t("org.pauseTitle")} block="group-pause" footnote={t("org.pauseHint")}>
      <SettingsRows>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {error && <p role="alert" className="w-full text-[13px] text-danger">{error}</p>}
          {state?.above && <p className="w-full text-[13px] text-ink-secondary">{t("org.pausedAbove", { name: state.above })}</p>}
          {state && (
            <button type="button" data-group-pause className={button} disabled={busy} onClick={() => void set(!state.paused)}>
              {state.paused ? t("org.resume") : t("org.pause")}
            </button>
          )}
          {!state && error && <button type="button" className={button} onClick={() => void load()}>{t("common.tryAgain")}</button>}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}
