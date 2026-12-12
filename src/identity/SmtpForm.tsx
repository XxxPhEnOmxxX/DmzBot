import { useId, useState, type FormEvent } from "react";

import { Select } from "@/components/Select";
import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import type { SmtpPreset, SmtpResponse, SmtpSecurity, SmtpSettingsInput } from "../../shared/identity/types";

// The same two as server/identity/smtp-config.ts: choosing one fills the server, the port and the security.
const PRESETS: Record<Exclude<SmtpPreset, "custom">, { host: string; port: number; security: SmtpSecurity }> = {
  google: { host: "smtp.gmail.com", port: 587, security: "starttls" },
  microsoft: { host: "smtp.office365.com", port: 587, security: "starttls" },
};

interface Props {
  /** What is saved; the password is never in it. */
  saved: SmtpResponse["settings"];
  /** Read only: the server's environment names the mail server. */
  readOnly?: boolean;
  busy?: boolean;
  error?: string | null;
  submitLabel: string;
  /** Extra buttons beside the submit one (the test send). */
  extra?: React.ReactNode;
  onSubmit: (settings: SmtpSettingsInput) => void;
}

/** The mail server's fields. Shared by the first set-up and Settings → Security. */
export function SmtpForm({ saved, readOnly = false, busy = false, error, submitLabel, extra, onSubmit }: Props) {
  const [preset, setPreset] = useState<SmtpPreset>(saved?.preset ?? "custom");
  const [host, setHost] = useState(saved?.host ?? "");
  const [port, setPort] = useState(String(saved?.port ?? 587));
  const [security, setSecurity] = useState<SmtpSecurity>(saved?.security ?? "starttls");
  const [user, setUser] = useState(saved?.user ?? "");
  const [password, setPassword] = useState("");
  const [from, setFrom] = useState(saved?.from ?? "");
  const presetId = useId();
  const securityId = useId();
  const locked = readOnly || busy;

  function choose(next: SmtpPreset) {
    setPreset(next);
    if (next === "custom") return;
    setHost(PRESETS[next].host);
    setPort(String(PRESETS[next].port));
    setSecurity(PRESETS[next].security);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || !host.trim() || !from.trim()) return;
    onSubmit({ preset, host: host.trim(), port: Number(port) || 587, security, user: user.trim(), from: from.trim(), ...(password ? { password } : {}) });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1">
        <label htmlFor={presetId} className="text-[12px] font-medium text-ink-secondary">{t("identity.smtp.provider")}</label>
        <Select id={presetId} value={preset} disabled={locked} onChange={(event) => choose(event.target.value as SmtpPreset)}>
          <option value="google">{t("identity.smtp.google")}</option>
          <option value="microsoft">{t("identity.smtp.microsoft")}</option>
          <option value="custom">{t("identity.smtp.custom")}</option>
        </Select>
      </div>
      <TextField label={t("identity.smtp.host")} name="host" value={host} onChange={setHost} disabled={locked} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label={t("identity.smtp.port")} name="port" value={port} onChange={(value) => setPort(value.replace(/\D/g, ""))} disabled={locked} maxLength={5} />
        <div className="flex flex-col gap-1">
          <label htmlFor={securityId} className="text-[12px] font-medium text-ink-secondary">{t("identity.smtp.security")}</label>
          <Select id={securityId} value={security} disabled={locked} onChange={(event) => setSecurity(event.target.value as SmtpSecurity)}>
            <option value="starttls">STARTTLS</option>
            <option value="tls">TLS</option>
          </Select>
        </div>
      </div>
      <TextField label={t("identity.smtp.user")} name="smtp-user" value={user} onChange={setUser} autoComplete="off" disabled={locked} />
      <TextField variant="password" label={t("identity.smtp.password")} name="smtp-password" value={password} onChange={setPassword} autoComplete="new-password" disabled={locked}
        help={saved?.passwordConfigured ? t("identity.smtp.passwordSaved") : undefined} />
      <TextField variant="email" label={t("identity.smtp.from")} name="from" value={from} onChange={setFrom} disabled={locked} />
      {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
      {readOnly ? null : (
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={locked} className="ui-button ui-button-md ui-button-primary">{submitLabel}</button>
          {extra}
        </div>
      )}
    </form>
  );
}
