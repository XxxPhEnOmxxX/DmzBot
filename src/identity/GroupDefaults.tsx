// What a new bot of this group starts with (ADR 0014): set by who manages the group, inherited down the tree field by
// field. Putting a bot that already exists into the group takes none of it.
import { useCallback, useEffect, useState } from "react";

import { Select } from "@/components/Select";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { loadDefaults, loadModelChoices, orgErrorText, saveDefaults, type GroupDefaultsView, type ModelChoice } from "@/lib/org-api";
import { CAPABILITY_PROFILE_IDS, type CapabilityProfileId } from "../../shared/capability-profiles";
import type { UnitDefaults } from "../../shared/org";

const button = "ui-button ui-button-md rounded-full";
const keyOf = (model: { instanceId: string; model: string }) => `${model.instanceId}::${model.model}`;
const approvalName = (mode: "ask" | "auto") => t(mode === "auto" ? "team.defaults.approvalAuto" : "team.defaults.approvalAsk");
const profileName = (id: CapabilityProfileId) => t(`botAccess.profile.${id}`);

export function GroupDefaults({ unitId }: { unitId: string }) {
  const [kept, setKept] = useState<GroupDefaultsView | null>(null);
  const [own, setOwn] = useState<UnitDefaults>({});
  const [models, setModels] = useState<ModelChoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    const [result, choices] = await Promise.all([loadDefaults(unitId), loadModelChoices()]);
    setModels(choices);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    if (!result.data.own || !result.data.effective) return setError(t("org.defaultsUnreadable"));
    setKept(result.data);
    setOwn(result.data.own);
  }, [unitId]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setBusy(true);
    setError(null);
    const result = await saveDefaults(unitId, own.soul?.trim() ? own : { ...own, soul: undefined });
    setBusy(false);
    if (!result.ok) return setError(orgErrorText(result.refusal));
    setKept(result.data);
    setOwn(result.data.own);
  };

  /** What a field left empty here gets: the groups above, else the installation's default. */
  const unset = <K extends keyof UnitDefaults>(key: K, name: (value: NonNullable<UnitDefaults[K]>) => string) => {
    const above = kept?.own[key] === undefined ? kept?.effective[key] : undefined;
    return above === undefined ? t("org.defaultsUnset") : t("org.defaultsInherited", { value: name(above as NonNullable<UnitDefaults[K]>) });
  };
  const set = (patch: UnitDefaults) => setOwn((now) => ({ ...now, ...patch }));
  const modelName = (model: { instanceId: string; model: string }) => models.find((one) => one.value === keyOf(model))?.label ?? `${model.instanceId} · ${model.model}`;
  const chosen = own.modelSelection && keyOf(own.modelSelection);

  return (
    <SettingsGroup label={t("org.defaultsTitle")} block="group-defaults" footnote={t("org.defaultsHint")}>
      <SettingsRows>
        {error && <p role="alert" className="px-4 py-3 text-[13px] text-danger">{error}</p>}
        {!kept ? (
          <div className="px-4 py-3">
            {error
              ? <button type="button" className={button} onClick={() => void load()}>{t("common.tryAgain")}</button>
              : <p role="status" className="text-[13px] text-ink-secondary">{t("org.contextLoading")}</p>}
          </div>
        ) : <>
          <SettingRow title={t("team.defaults.modelLabel")}>
            <Select aria-label={t("team.defaults.modelLabel")} value={chosen ?? ""} onChange={(event) => {
              const [instanceId, model] = event.target.value.split("::");
              set({ modelSelection: model ? { instanceId: instanceId!, model } : undefined });
            }}>
              <option value="">{unset("modelSelection", modelName)}</option>
              {own.modelSelection && !models.some((one) => one.value === chosen) && <option value={chosen}>{modelName(own.modelSelection)}</option>}
              {models.map((one) => <option key={one.value} value={one.value}>{one.label}</option>)}
            </Select>
          </SettingRow>
          <SettingRow title={t("team.defaults.approvalLabel")}>
            <Select aria-label={t("team.defaults.approvalLabel")} value={own.approvalMode ?? ""} onChange={(event) => set({ approvalMode: (event.target.value || undefined) as UnitDefaults["approvalMode"] })}>
              <option value="">{unset("approvalMode", approvalName)}</option>
              {(["ask", "auto"] as const).map((mode) => <option key={mode} value={mode}>{approvalName(mode)}</option>)}
            </Select>
          </SettingRow>
          <SettingRow title={t("org.defaultsProfile")}>
            <Select aria-label={t("org.defaultsProfile")} value={own.capabilityProfile ?? ""} onChange={(event) => set({ capabilityProfile: (event.target.value || undefined) as CapabilityProfileId | undefined })}>
              <option value="">{unset("capabilityProfile", profileName)}</option>
              {CAPABILITY_PROFILE_IDS.map((id) => <option key={id} value={id}>{profileName(id)}</option>)}
            </Select>
          </SettingRow>
          <div className="flex flex-col gap-2 px-4 py-3">
            <span aria-hidden="true" className="text-[13px] text-ink">{t("team.defaults.soulLabel")}</span>
            <textarea dir="auto" aria-label={t("team.defaults.soulLabel")} value={own.soul ?? ""} rows={4}
              placeholder={(kept.own.soul === undefined && kept.effective.soul) || ""} onChange={(event) => set({ soul: event.target.value })}
              className="w-full resize-y rounded-xl border border-hairline/60 bg-inset px-3 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-secondary focus:border-accent/50" />
            <button type="button" className={`${button} ui-button-primary w-fit`} disabled={busy || JSON.stringify(own) === JSON.stringify(kept.own)} onClick={() => void save()}>{t("org.defaultsSave")}</button>
          </div>
        </>}
      </SettingsRows>
    </SettingsGroup>
  );
}
