// Settings → Your account in server mode: who this is, password, address, the code by email (stated, no control), the
// devices, the script tokens (Advanced only) and Sign out.
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DataList, type DataListRow } from "@/components/DataList";
import { Select } from "@/components/Select";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { profileLabel } from "./profile-label";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api } from "@/state/store";
import { TOKEN_PERMISSIONS, type Permission } from "../../shared/identity/permissions";
import type { CreateTokenResponse, DeviceInfo, MeResponse, ScriptTokenInfo } from "../../shared/identity/types";
import { identityDelete, identityGet, identityPost, type Result } from "./identity-api";
import { Panel } from "./Panel";
import { passwordLongEnough } from "./PasswordMeter";
import { refusalText } from "./use-form";
import { reloadIdentity } from "./use-identity";
import { useReauth } from "./ReauthDialog";

const day = (ms: number) => new Date(ms).toLocaleDateString();
const smallButton = "ui-button ui-button-md rounded-full";

/** A line of status under a form, announced when it changes. */
function Notice({ text, error }: { text: string | null; error?: boolean }) {
  return text ? <p role={error ? "alert" : "status"} className={`text-[12px] leading-4 ${error ? "text-danger" : "text-ink-secondary"}`}>{text}</p> : null;
}

function PasswordForm({ ask }: { ask: ReturnType<typeof useReauth>["ask"] }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!passwordLongEnough(next)) { setMessage({ text: t("identity.password.short"), error: true }); return; }
    setBusy(true);
    setMessage(null);
    const result = await ask(() => identityPost("/api/identity/me/password", { currentPassword: current, newPassword: next }));
    setBusy(false);
    if (!result.ok) { setMessage({ text: refusalText(result.refusal), error: true }); return; }
    setCurrent(""); setNext(""); setOpen(false);
    setMessage({ text: t("identity.account.passwordChanged"), error: false });
    void reloadIdentity();
  }
  return (
    <SettingRow title={t("identity.account.password")} subtitle={!open ? <Notice text={message?.text ?? null} error={message?.error} /> : undefined}>
      {!open && <button type="button" className={smallButton} onClick={() => setOpen(true)}>{t("identity.account.changePassword")}</button>}
      {open && (
        <form onSubmit={(event) => void submit(event)} className="flex w-full max-w-[320px] flex-col gap-3" noValidate>
          <TextField label={t("identity.account.currentPassword")} variant="password" value={current} onChange={setCurrent} autoComplete="current-password" disabled={busy} />
          <TextField label={t("identity.field.newPassword")} variant="password" value={next} onChange={setNext} autoComplete="new-password" disabled={busy} />
          <Notice text={message?.text ?? null} error={message?.error} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !current || !next} className={`${smallButton} ui-button-primary`}>{t("identity.account.savePassword")}</button>
            <button type="button" className={smallButton} onClick={() => { setOpen(false); setMessage(null); }}>{t("common.cancel")}</button>
          </div>
        </form>
      )}
    </SettingRow>
  );
}

function NameForm({ me }: { me: MeResponse }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(me.person.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    const result = await identityPost("/api/identity/me/name", { name });
    setBusy(false);
    if (!result.ok) { setError(refusalText(result.refusal)); return; }
    setOpen(false);
    void reloadIdentity();
  }
  return (
    <SettingRow title={t("identity.field.name")} subtitle={<span dir="auto" data-account-name="">{me.person.name}</span>}>
      {!open && <button type="button" className={smallButton} onClick={() => { setName(me.person.name); setOpen(true); }}>{t("identity.account.changeName")}</button>}
      {open && (
        <form data-name-form="" onSubmit={(event) => void submit(event)} className="flex w-full max-w-[320px] flex-col gap-3" noValidate>
          <TextField label={t("identity.field.name")} value={name} onChange={setName} autoComplete="name" disabled={busy} />
          <Notice text={error} error />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !name.trim()} className={`${smallButton} ui-button-primary`}>{t("identity.account.saveName")}</button>
            <button type="button" className={smallButton} onClick={() => { setOpen(false); setError(null); }}>{t("common.cancel")}</button>
          </div>
        </form>
      )}
    </SettingRow>
  );
}

function EmailForm({ me, ask }: { me: MeResponse; ask: ReturnType<typeof useReauth>["ask"] }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    setMessage(null);
    const result = await ask(() => identityPost("/api/identity/me/email", { email: email.trim() }));
    setBusy(false);
    if (!result.ok) { setMessage({ text: result.refusal.message, error: true }); return; }
    setOpen(false); setEmail("");
    setMessage({ text: t("identity.account.emailSent"), error: false });
  }
  return (
    <SettingRow title={t("identity.field.email")} subtitle={<span dir="auto" className="break-all">{me.person.email}</span>}>
      {!open && <button type="button" className={smallButton} onClick={() => setOpen(true)}>{t("identity.account.changeEmail")}</button>}
      {open && (
        <form onSubmit={(event) => void submit(event)} className="flex w-full max-w-[320px] flex-col gap-3" noValidate>
          <TextField label={t("identity.account.newEmail")} variant="email" value={email} onChange={setEmail} autoComplete="email" help={t("identity.account.emailHelp")} disabled={busy} />
          <Notice text={message?.text ?? null} error={message?.error} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !email.trim()} className={`${smallButton} ui-button-primary`}>{t("identity.account.sendEmailLink")}</button>
            <button type="button" className={smallButton} onClick={() => { setOpen(false); setMessage(null); }}>{t("common.cancel")}</button>
          </div>
        </form>
      )}
      {!open && message && <Notice text={message.text} error={message.error} />}
    </SettingRow>
  );
}

const codeStateText = (me: MeResponse): string => {
  if (!me.mfa.required) return t("identity.account.codeNotRequired");
  return t(me.mfa.reason === "permissions" ? "identity.account.codeRole" : me.mfa.reason === "exception" ? "identity.account.codeException" : "identity.account.codeServer");
};

function Devices({ ask }: { ask: ReturnType<typeof useReauth>["ask"] }) {
  void ask;
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [endError, setEndError] = useState<string | null>(null);
  /** One device, or every device but this one. */
  const [ending, setEnding] = useState<DeviceInfo | "others" | null>(null);
  const load = useCallback(async () => {
    const result = await identityGet<{ devices: DeviceInfo[] }>("/api/identity/me/devices");
    if (result.ok) setDevices(result.data.devices); else setFailed(result.refusal.message);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function end(target: DeviceInfo | "others") {
    setEndError(null);
    const result = target === "others"
      ? await identityPost("/api/identity/me/devices/sign-out-others")
      : await identityDelete(`/api/identity/me/devices/${encodeURIComponent(target.id)}`);
    if (!result.ok) setEndError(result.refusal.message);
    await load();
  }
  const rows: DataListRow[] | undefined = devices?.map((device) => ({
    id: device.id,
    title: device.label,
    meta: [device.platform, device.ipPrefix, t("identity.account.lastSeen", { date: day(device.lastSeenAt) })].filter(Boolean).join(" · "),
    badge: device.current ? <span data-current-device="" className="text-[11px] text-ink-secondary">{t("identity.account.thisDevice")}</span> : undefined,
    actions: device.current ? undefined : <button type="button" className={smallButton} onClick={() => setEnding(device)}>{t("identity.account.endDevice")}</button>,
  }));
  return (
    <SettingsGroup label={t("identity.account.devices")} block="devices"
      actions={devices && devices.length > 1 ? <button type="button" className={smallButton} onClick={() => setEnding("others")}>{t("identity.account.endOthers")}</button> : undefined}>
      <Panel>
        <DataList label={t("identity.account.devices")} rows={rows} loading={!devices && !failed} empty={t("identity.account.noDevices")} />
        <Notice text={failed} error />
        <Notice text={endError} error />
      </Panel>
      <ConfirmDialog open={ending !== null}
        title={ending === "others" ? t("identity.account.endOthersTitle") : t("identity.account.endDeviceTitle", { device: ending?.label ?? "" })}
        body={ending === "others" ? t("identity.account.endOthersBody") : t("identity.account.endDeviceBody")}
        confirmLabel={ending === "others" ? t("identity.account.endOthers") : t("identity.account.endDevice")}
        onCancel={() => setEnding(null)} onConfirm={() => { setEnding(null); if (ending) void end(ending); }} />
    </SettingsGroup>
  );
}

function TokenReveal({ token }: { token: string }) {
  const { copy, state } = useCopyFeedback(token);
  return (
    <div role="status" data-new-token="" className="flex flex-col gap-2 rounded-lg bg-inset p-3">
      <p className="text-[12px] text-ink-secondary">{t("identity.tokens.once")}</p>
      <code className="break-all text-[12px] text-ink" dir="ltr">{token}</code>
      <button type="button" className={smallButton} onClick={copy}>{state === "copied" ? t("identity.field.copied") : t("common.copy")}</button>
    </div>
  );
}

const permissionName = (permission: Permission) => t(`permission.${permission}.name` as LocaleKey);

/** What the new token may do, out of what this person can do. Nothing starts turned on. */
function TokenPermissions({ offered, chosen, onToggle }: { offered: Permission[]; chosen: ReadonlySet<Permission>; onToggle: (permission: Permission) => void }) {
  return (
    <fieldset data-token-permissions="" className="flex flex-col">
      <legend className="text-[12px] font-medium text-ink-secondary">{t("identity.tokens.permissions")}</legend>
      <p className="text-[12px] leading-4 text-ink-secondary">{t("identity.tokens.permissionsHelp")}</p>
      {offered.map((permission) => (
        <div key={permission} className="flex min-h-11 items-center gap-4 py-1.5">
          <div className="min-w-0 flex-1">
            <p id={`token-${permission}`} data-token-permission-name="" className="break-words text-[13px] text-ink">{permissionName(permission)}</p>
            <p id={`token-${permission}-help`} className="break-words text-[12px] leading-4 text-ink-secondary">{t(`permission.${permission}.help` as LocaleKey)}</p>
          </div>
          <Switch checked={chosen.has(permission)} aria-labelledby={`token-${permission}`} aria-describedby={`token-${permission}-help`} onClick={() => onToggle(permission)} />
        </div>
      ))}
    </fieldset>
  );
}

function Tokens({ me, ask }: { me: MeResponse; ask: ReturnType<typeof useReauth>["ask"] }) {
  const offered = TOKEN_PERMISSIONS.filter((permission) => me.permissions.includes(permission));
  const [chosen, setChosen] = useState<ReadonlySet<Permission>>(new Set());
  const toggle = (permission: Permission) => setChosen((current) => {
    const next = new Set(current);
    if (!next.delete(permission)) next.add(permission);
    return next;
  });
  const [tokens, setTokens] = useState<ScriptTokenInfo[] | null>(null);
  const [name, setName] = useState("");
  const [days, setDays] = useState("30");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await identityGet<{ tokens: ScriptTokenInfo[] }>("/api/identity/me/tokens");
    if (result.ok) setTokens(result.data.tokens);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setError(null);
    const result: Result<CreateTokenResponse> = await ask(() => identityPost<CreateTokenResponse>("/api/identity/me/tokens", { name: name.trim(), days: Number(days), permissions: offered.filter((permission) => chosen.has(permission)) }));
    if (!result.ok) { setError(result.refusal.message); return; }
    setFresh(result.data.token);
    setName("");
    setChosen(new Set());
    await load();
  }
  const [revoking, setRevoking] = useState<ScriptTokenInfo | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  async function revoke(id: string) {
    setRevokeError(null);
    const result = await identityDelete(`/api/identity/me/tokens/${encodeURIComponent(id)}`);
    if (!result.ok) setRevokeError(result.refusal.message);
    await load();
  }
  const rows = tokens?.map((token): DataListRow => ({
    id: token.id,
    title: token.name,
    meta: [`${token.prefix}…`, t("identity.tokens.expires", { date: day(token.expiresAt) }), token.lastUsedAt ? t("identity.account.lastSeen", { date: day(token.lastUsedAt) }) : t("identity.tokens.neverUsed"),
      token.permissions?.length ? token.permissions.map(permissionName).join(", ") : t("identity.tokens.chatOnly")].join(" · "),
    actions: <button type="button" className={smallButton} onClick={() => setRevoking(token)}>{t("identity.tokens.revoke")}</button>,
  }));
  return (
    <SettingsGroup label={t("identity.tokens.title")} block="script-tokens" description={t("identity.tokens.help")}>
      <Panel>
      {me.permissions.includes("tokens.create") && <form onSubmit={(event) => void create(event)} className="flex flex-col gap-3" noValidate>
        <TextField label={t("identity.tokens.name")} value={name} onChange={setName} maxLength={60} />
        <div className="flex flex-col gap-1">
          <label htmlFor="identity-token-days" className="text-[12px] font-medium text-ink-secondary">{t("identity.tokens.lasts")}</label>
          <Select id="identity-token-days" value={days} onChange={(event) => setDays(event.target.value)}>
            {["30", "60", "90"].map((value) => <option key={value} value={value}>{t("identity.tokens.days", { count: value })}</option>)}
          </Select>
        </div>
        {offered.length > 0 && <TokenPermissions offered={offered} chosen={chosen} onToggle={toggle} />}
        <Notice text={error} error />
        <div><button type="submit" disabled={!name.trim()} className={`${smallButton} ui-button-primary`}>{t("identity.tokens.create")}</button></div>
      </form>}
      {fresh && <TokenReveal token={fresh} />}
      <Notice text={revokeError} error />
      <DataList label={t("identity.tokens.title")} rows={rows} loading={!tokens} empty={t("identity.tokens.none")} />
      </Panel>
      <ConfirmDialog open={revoking !== null} title={t("identity.tokens.revokeTitle", { name: revoking?.name ?? "" })} body={t("identity.tokens.revokeBody")}
        confirmLabel={t("identity.tokens.revoke")} onCancel={() => setRevoking(null)} onConfirm={() => { setRevoking(null); if (revoking) void revoke(revoking.id); }} />
    </SettingsGroup>
  );
}

export function IdentityAccount({ me, advanced }: { me: MeResponse; advanced: boolean }) {
  const { ask, dialog } = useReauth();
  return <>
    <SettingsGroup block="you">
      <SettingsRows>
        <NameForm me={me} />
        <EmailForm me={me} ask={ask} />
        <SettingRow title={t("identity.account.profile")} subtitle={profileLabel(me.person.profile)}>{null}</SettingRow>
        <PasswordForm ask={ask} />
        <SettingRow title={t("identity.account.code")} subtitle={codeStateText(me)}>{null}</SettingRow>
      </SettingsRows>
    </SettingsGroup>
    <Devices ask={ask} />
    {advanced && <Tokens me={me} ask={ask} />}
    <SettingsGroup block="sign-out">
      <SettingsRows>
        <SettingRow title={t("settings.account.signOutBrowser")}>
          <button type="button" data-danger="" className="settings-quiet cursor-pointer" onClick={() => void api("/api/auth/logout", { method: "POST" }).finally(() => location.reload())}>{t("settings.account.signOutShort")}</button>
        </SettingRow>
      </SettingsRows>
    </SettingsGroup>
    {dialog}
  </>;
}
