// Settings → Security → agents from outside (2026-12-14-28), for who holds server.manage: an engine this server did not
// start, holding a standing capability for one conversation of a bot, and who is responsible for what it hands on.
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import { SettingRow, SettingsEmptyRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";

interface Person { key: string; name: string }
interface Agent { id: string; origin: "app" | "file"; botId: string; name: string; responsible: Person | null; pausedReason?: string }
interface Options { people: Person[] }

const BASE = "/api/external-agents";
const EMPTY: Options = { people: [] };
const optionsOf = (botId: string) => api(`${BASE}/options?botId=${encodeURIComponent(botId)}`) as Promise<Options>;
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const reason = (cause: unknown) => (cause instanceof Error ? cause.message : t("externalAgents.actionFailed"));

function AddAgent({ done, cancel }: { done: () => void; cancel: () => void }) {
  const bots = useStoreSelector((state) => state.bots);
  const [form, setForm] = useState({ name: "", botId: "", responsible: "", key: "" });
  const [options, setOptions] = useState(EMPTY);
  const [generated, setGenerated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof form>) => { setForm((before) => ({ ...before, ...change })); setError(null); };

  const chooseBot = async (botId: string) => {
    set({ botId, responsible: "" });
    setOptions(EMPTY);
    if (!botId) return;
    try { setOptions(await optionsOf(botId)); } catch (cause) { setError(reason(cause)); }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api(BASE, { method: "POST", body: JSON.stringify(form) });
      done();
    } catch (cause) {
      setError(reason(cause));
    } finally {
      setBusy(false);
    }
  };
  const complete = Object.values(form).every((value) => value.trim());

  return (
    <form noValidate onSubmit={(event) => void save(event)} className="flex flex-col gap-3 px-4 py-3">
      <TextField label={t("externalAgents.name")} value={form.name} onChange={(name) => set({ name })} maxLength={80} autoComplete="off" />
      <Select aria-label={t("externalAgents.bot")} value={form.botId} onChange={(event) => void chooseBot(event.target.value)}>
        <option value="">{t("externalAgents.bot")}</option>
        {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
      </Select>
      <Select aria-label={t("externalAgents.responsible")} value={form.responsible} onChange={(event) => set({ responsible: event.target.value })}>
        <option value="">{t("externalAgents.responsible")}</option>
        {options.people.map((one) => <option key={one.key} value={one.key}>{one.name}</option>)}
      </Select>
      <TextField label={t("externalAgents.key")} variant={generated ? "text" : "password"} value={form.key} onChange={(key) => { setGenerated(false); set({ key }); }}
        help={t("externalAgents.keyHelp")} autoComplete="off" />
      {error && <p role="alert" className="text-[12px] leading-4 text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !complete} className="ui-button ui-button-sm ui-button-primary">{t("common.save")}</button>
        <button type="button" className="ui-button ui-button-sm" onClick={() => { setGenerated(true); set({ key: newKey() }); }}>{t("externalAgents.generate")}</button>
        <button type="button" className="ui-button ui-button-sm" onClick={cancel}>{t("common.cancel")}</button>
      </div>
    </form>
  );
}

/** Choosing who is responsible: the people are read when asked for. */
function Responsible({ agent, done, fail }: { agent: Agent; done: () => void; fail: (cause: unknown) => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  if (!people) {
    return (
      <button type="button" className="ui-button ui-button-sm" onClick={() => void optionsOf(agent.botId).then((found) => setPeople(found.people), fail)}>
        {t("externalAgents.choose")}
      </button>
    );
  }
  return (
    <Select size="sm" aria-label={t("externalAgents.responsible")} value={agent.responsible?.key ?? ""}
      onChange={(event) => void api(`${BASE}/${agent.id}`, { method: "PATCH", body: JSON.stringify({ responsible: event.target.value }) }).then(done, fail)}>
      {!agent.responsible && <option value="">{t("externalAgents.responsible")}</option>}
      {people.map((one) => <option key={one.key} value={one.key}>{one.name}</option>)}
    </Select>
  );
}

export function ExternalAgentsSection() {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [taking, setTaking] = useState<Agent | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (cause: unknown) => setError(reason(cause));
  const load = useCallback(async () => {
    try { setAgents((await api(BASE) as { agents: Agent[] }).agents); setError(null); } catch (cause) { setError(reason(cause)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const revoke = async (agent: Agent) => {
    setBusy(true);
    try { await api(`${BASE}/${agent.id}`, { method: "DELETE" }); await load(); } catch (cause) { fail(cause); }
    setBusy(false);
    setTaking(null);
  };
  const state = (agent: Agent) => [
    agent.responsible ? t("externalAgents.responsibleIs", { name: agent.responsible.name }) : t("externalAgents.nobody"),
    agent.pausedReason ? t("externalAgents.stopped") : "",
    agent.origin === "file" ? t("externalAgents.fromFile") : "",
  ].filter(Boolean).join(" · ");

  return (
    <div data-settings-block="external-agents" className="scroll-mt-4">
      <SettingsGroup label={t("externalAgents.title")} description={t("externalAgents.description")}>
        <SettingsRows>
          {agents?.length === 0 && <SettingsEmptyRow>{t("externalAgents.empty")}</SettingsEmptyRow>}
          {agents?.map((agent) => (
            <SettingRow key={agent.id} title={agent.name} subtitle={state(agent)}>
              <span className="flex flex-wrap items-center gap-2">
                <Responsible agent={agent} done={() => void load()} fail={fail} />
                {agent.origin === "app" && <button type="button" className="ui-button ui-button-sm" onClick={() => setTaking(agent)}>{t("externalAgents.revoke")}</button>}
              </span>
            </SettingRow>
          ))}
          {adding
            ? <AddAgent done={() => { setAdding(false); void load(); }} cancel={() => setAdding(false)} />
            : <div className="px-4 py-3"><button type="button" className="ui-button ui-button-sm" onClick={() => setAdding(true)}>{t("externalAgents.add")}</button></div>}
        </SettingsRows>
        {error && <p role="alert" className="px-4 text-[12px] leading-4 text-danger">{error}</p>}
      </SettingsGroup>
      <ConfirmDialog open={taking !== null} title={t("externalAgents.revokeTitle")} body={t("externalAgents.revokeBody", { name: taking?.name ?? "" })}
        confirmLabel={t("externalAgents.revokeConfirm")} pending={busy} onCancel={() => setTaking(null)} onConfirm={() => taking && void revoke(taking)} />
    </div>
  );
}
