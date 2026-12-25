// Settings → Security, for whoever holds agents.network: the exact internal addresses released in server mode, one list
// for each use in shared/internal-addresses.ts (ADR 0012, 5.5). The server resolves and judges each address.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { DataList, type DataListRow } from "@/components/DataList";
import { SettingsGroup } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { identityRequest } from "@/identity/identity-api";
import { Panel } from "@/identity/Panel";
import { t } from "@/lib/i18n";
import { ADDRESS_USES, type AddressUse } from "../../../shared/internal-addresses";

interface Released { use: AddressUse; address: string; addresses: string[] }
interface Answer { entries: Released[]; suggested?: Record<string, string> }
type Method = "POST" | "PUT" | "DELETE";

const PATH = "/api/agent-addresses";
const rowButton = "ui-button ui-button-sm ui-button-ghost";

function AddressList({ use, entries, onEntries, suggested }: { use: AddressUse; entries: Released[] | null; onEntries: (entries: Released[]) => void; suggested?: string }) {
  const [value, setValue] = useState("");
  useEffect(() => { if (suggested) setValue(suggested); }, [suggested]);
  const [changing, setChanging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState<{ address: string; text: string; error: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const title = t(`settings.addresses.${use}`);

  const send = async (method: Method, body: { address: string; previous?: string }) => {
    setBusy(true); setFormError(null); setNote(null);
    const result = await identityRequest<Answer>(method, PATH, { use, ...body });
    setBusy(false);
    if (result.ok) onEntries(result.data.entries);
    return result;
  };
  const stopChanging = () => { setChanging(null); setValue(""); setFormError(null); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = value.trim();
    if (!address || busy) return;
    const result = await send(changing ? "PUT" : "POST", changing ? { previous: changing, address } : { address });
    if (result.ok) stopChanging(); else setFormError(result.refusal.message);
  };
  const recheck = async (address: string) => {
    const result = await send("PUT", { previous: address, address });
    setNote({ address, text: result.ok ? t("settings.addresses.checked") : result.refusal.message, error: !result.ok });
  };
  const remove = async (address: string) => {
    const result = await send("DELETE", { address });
    if (!result.ok) setNote({ address, text: result.refusal.message, error: true });
    else if (changing === address) stopChanging();
  };
  const change = (address: string) => { setChanging(address); setValue(address); setFormError(null); field.current?.focus(); };

  const action = (label: string, address: string, run: () => void) => (
    <button type="button" disabled={busy} className={rowButton} aria-label={t("settings.addresses.rowLabel", { action: label, address })} onClick={run}>{label}</button>
  );
  const rows: DataListRow[] = (entries ?? []).filter((entry) => entry.use === use).map((entry) => ({
    id: entry.address,
    title: entry.address,
    meta: t("settings.addresses.resolved", { addresses: entry.addresses.join(", ") }),
    badge: note?.address === entry.address
      ? <span role={note.error ? "alert" : "status"} className={`w-full text-[12px] ${note.error ? "text-danger" : "text-ink-secondary"}`}>{note.text}</span>
      : undefined,
    actions: <>
      {action(t("settings.addresses.recheck"), entry.address, () => void recheck(entry.address))}
      {action(t("settings.addresses.change"), entry.address, () => change(entry.address))}
      {action(t("settings.addresses.remove"), entry.address, () => void remove(entry.address))}
    </>,
  }));

  return (
    <Panel>
      <div data-address-list={use} className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h4 className="text-[13px] font-medium text-ink">{title}</h4>
          <p className="text-[12px] text-ink-secondary">{t(`settings.addresses.${use}Hint`)}</p>
          {use === "browser" && <p className="text-[12px] text-ink-secondary">{t("settings.addresses.agentPolicyHint")}</p>}
        </div>
        {suggested && <p className="break-all text-[12px] text-ink">{t("settings.addresses.suggested", { address: suggested })}</p>}
        <DataList label={title} rows={rows} loading={entries === null} empty={t("settings.addresses.empty")} />
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2" noValidate>
          <TextField ref={field} wrap={suggested !== undefined} label={t("settings.addresses.address")} value={value} onChange={setValue} error={formError}
            help={t("settings.addresses.example", { example: t(`settings.addresses.${use}Placeholder`) })} disabled={entries === null} />
          <div className="flex items-center gap-2">
            <button type="submit" disabled={busy || !value.trim()} className="ui-button ui-button-md ui-button-primary rounded-full">
              {changing ? t("settings.addresses.saveChange") : t("settings.addresses.add")}
            </button>
            {changing && <button type="button" disabled={busy} className="ui-button ui-button-md rounded-full" onClick={stopChanging}>{t("settings.addresses.cancel")}</button>}
          </div>
        </form>
      </div>
    </Panel>
  );
}

function useReleased() {
  const [entries, setEntries] = useState<Released[] | null>(null);
  const [suggested, setSuggested] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    const result = await identityRequest<Answer>("GET", PATH);
    if (result.ok) { setEntries(result.data.entries); setSuggested(result.data.suggested ?? {}); } else setError(result.refusal.message);
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { entries, setEntries, suggested, error, load };
}

function Failed({ error, retry }: { error: string; retry: () => void }) {
  return (
    <Panel>
      <p role="alert" className="text-[13px] text-danger">{error}</p>
      <button type="button" className="ui-button ui-button-md self-start rounded-full" onClick={retry}>{t("common.tryAgain")}</button>
    </Panel>
  );
}

/** The data list in the conversation (app_settings show_card), with the address the bot suggested for this row. */
export function ReleasedDataAddresses({ messageId }: { messageId: string }) {
  const { entries, setEntries, suggested, error, load } = useReleased();
  if (error) return <Failed error={error} retry={() => void load()} />;
  return <AddressList use="data" entries={entries} onEntries={setEntries} suggested={suggested[messageId]} />;
}

export function InternalAddresses() {
  const { entries, setEntries, error, load } = useReleased();
  return (
    <SettingsGroup label={t("settings.addresses.title")} block="addresses" description={t("settings.addresses.intro")}>
      {error
        ? <Failed error={error} retry={() => void load()} />
        : ADDRESS_USES.map((use) => <AddressList key={use} use={use} entries={entries} onEntries={setEntries} />)}
    </SettingsGroup>
  );
}
