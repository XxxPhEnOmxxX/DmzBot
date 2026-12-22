import { useState } from "react";

import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { ApiError, api, type InstanceInfo } from "@/state/store";
import { useShowInstances } from "@/state/use-show-instances";
import { engineReady } from "./EngineLibrary";
import { Select } from "./Select";
import { SettingRow } from "./SettingsPrimitives";

/** The model an account answers teammates' consults and notices on (ADR 0018), for the bots that turn it on. */
export function LightModelSetting({ instance, accountName }: { instance: InstanceInfo; accountName?: string }) {
  const showInstances = useShowInstances();
  const advanced = useAdvancedMode();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = instance.lightModel;
  const offered = instance.models.options.filter((model) => model.id === saved || (!model.orgBlocked && !model.needsCliUpdate));
  if (!advanced || instance.readOnly || !engineReady(instance) || (!offered.length && !saved)) return null;

  const save = async (lightModel: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await showInstances(await api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ lightModel }) }));
    } catch (cause) {
      setError(t(cause instanceof ApiError && cause.status === 409 ? "lightModel.busy" : "lightModel.failed"));
    } finally {
      setSaving(false);
    }
  };

  const title = accountName ? `${t("lightModel.title")} · ${accountName}` : t("lightModel.title");
  const listed = offered.find((model) => model.id === saved);
  const refused = saved !== undefined && instance.lightModelRefused === true;
  const message = (refused || error) && <>
    {refused && <span role="status" className="block text-warning">{t("lightModel.refused", { model: listed?.label || saved })}</span>}
    {error && <span role="alert" className="block text-danger">{error}</span>}
  </>;
  return (
    <div data-light-model={instance.instanceId} className="mt-3">
      <SettingRow title={title} subtitle={t("lightModel.help")} message={message} className="px-0">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {refused && <button type="button" data-light-model-retry="" className="ui-button ui-button-sm" disabled={saving} onClick={() => void save(saved)}>{t("common.tryAgain")}</button>}
          <Select size="sm" className="max-w-full" aria-label={title} value={saved ?? ""} aria-disabled={saving} onChange={(event) => void save(event.target.value || null)}>
            <option value="">{t("lightModel.none")}</option>
            {saved !== undefined && !listed && <option value={saved}>{saved}</option>}
            {offered.map(({ id, label }) => <option key={id} value={id}>{label || id}</option>)}
          </Select>
        </div>
      </SettingRow>
    </div>
  );
}
