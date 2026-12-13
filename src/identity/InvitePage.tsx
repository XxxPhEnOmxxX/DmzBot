import { useRef, useState, type FormEvent } from "react";

import { TextField } from "@/components/TextField";
import { activeLocale, t } from "@/lib/i18n";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton } from "./IdentityShell";
import { PasswordMeter, passwordLongEnough } from "./PasswordMeter";
import { refusalText, useFocusRequest, useForm } from "./use-form";

/** Accepting an invitation: the email is the one invited and cannot change; the person gives a name and a password. */
export function InvitePage({ token, email, serverName, onDone }: { token: string; email: string; serverName: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, setError, send } = useForm();
  const field = useRef<HTMLInputElement>(null);
  const focus = useFocusRequest();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim() || !passwordLongEnough(password)) return;
    const result = await send(() => identityPost("/api/identity/invites/accept", { token, name: name.trim(), password, language: activeLocale() }));
    if (result.ok) return onDone();
    setPassword("");
    setError(refusalText(result.refusal));
    focus(field);
  }

  return (
    <IdentityShell>
      <h1 className="text-[20px] font-semibold text-ink" dir="auto">{t("identity.invite.title", { server: serverName })}</h1>
      <dl className="mt-4 text-[14px]">
        <dt className="text-[12px] font-medium text-ink-secondary">{t("identity.field.email")}</dt>
        <dd dir="auto" className="break-words text-ink">{email}</dd>
      </dl>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
        <TextField label={t("identity.field.name")} value={name} onChange={setName} autoComplete="name" name="name" maxLength={80} disabled={busy} />
        <div className="flex flex-col gap-1">
          <TextField ref={field} variant="password" label={t("identity.field.password")} value={password} onChange={setPassword} autoComplete="new-password" name="new-password" error={error} disabled={busy} />
          <PasswordMeter value={password} />
        </div>
        <button type="submit" disabled={busy || !name.trim() || !passwordLongEnough(password)} className={primaryButton}>{t(busy ? "identity.invite.busy" : "identity.invite.submit")}</button>
      </form>
    </IdentityShell>
  );
}
