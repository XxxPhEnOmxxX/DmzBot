// Settings → Security: the organization's switch for public links (off from the factory) and how long one may stay up
// (ADR 0026). Behind server.manage, which the server checks on every write.
import { useEffect, useState, type FormEvent } from "react";
import type { PublicLinksAdmin, PublicLinkValidity } from "../../../shared/published-page";
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import { api, ApiError } from "@/state/api";
import { Panel } from "@/identity/Panel";
import { Select } from "../Select";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "../SettingsPrimitives";
import { TextField } from "../TextField";
import { choiceDays, choiceValue, daysLabel } from "./validity";

const PATH = "/api/server/public-links";
const listed = (value: string) => value.split(/[\s,;]+/).filter(Boolean).map(Number);

function ValidityForm({ saved, busy, onSave }: { saved: PublicLinkValidity; busy: boolean; onSave(next: PublicLinkValidity): void }) {
  const [days, setDays] = useState(saved.days.join(", "));
  const [marked, setMarked] = useState(choiceValue(saved.defaultDays));
  const [longest, setLongest] = useState(saved.maxDays === null ? "" : String(saved.maxDays));
  const offered = listed(days).filter((each) => Number.isInteger(each) && each > 0);
  const choices: Array<number | null> = [...offered, ...(longest.trim() ? [] : [null])];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ days: listed(days), defaultDays: choiceDays(marked), maxDays: longest.trim() ? Number(longest) : null });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <TextField label={t("publicLink.settings.days")} value={days} onChange={setDays} help={t("publicLink.settings.daysHelp")} />
      <label className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink">
        {t("publicLink.settings.default")}
        <Select value={marked} className="w-48" onChange={(event) => setMarked(event.target.value)}>
          {choices.map((each) => <option key={choiceValue(each)} value={choiceValue(each)}>{daysLabel(each)}</option>)}
        </Select>
      </label>
      <TextField label={t("publicLink.settings.longest")} value={longest} onChange={setLongest} help={t("publicLink.settings.longestHelp")} />
      <div><button type="submit" disabled={busy} className="ui-button ui-button-md ui-button-primary rounded-full">{t("common.save")}</button></div>
    </form>
  );
}

export function PublicLinkSettings() {
  const [held, setHeld] = useState<PublicLinksAdmin | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    void api<PublicLinksAdmin>(PATH).then(setHeld, () => setProblem(t("publicLink.admin.loadFailed")));
  }, []);
  const save = async (change: Partial<PublicLinkValidity> & { enabled?: boolean }) => {
    setBusy(true);
    setProblem("");
    try {
      setHeld(await api<PublicLinksAdmin>(`${PATH}/settings`, { method: "PUT", body: JSON.stringify(change) }));
    } catch (error) {
      setProblem(serverErrorText(error instanceof ApiError ? error.body : null, t("publicLink.failed")));
    }
    setBusy(false);
  };
  return (
    <SettingsGroup label={t("publicLink.admin.title")} block="public-links" description={t("publicLink.settings.description")}>
      {held && <>
        <SettingsRows>
          <SettingRow title={t("publicLink.settings.switch")} subtitle={t("publicLink.settings.switchHelp")}>
            <Switch checked={held.enabled} aria-label={t("publicLink.settings.switch")} disabled={busy} onClick={() => void save({ enabled: !held.enabled })} />
          </SettingRow>
        </SettingsRows>
        <Panel><ValidityForm key={JSON.stringify(held.validity)} saved={held.validity} busy={busy} onSave={(next) => void save(next)} /></Panel>
      </>}
      {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
    </SettingsGroup>
  );
}
