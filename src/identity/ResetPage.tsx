import { useRef, useState, type FormEvent } from "react";

import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton } from "./IdentityShell";
import { PasswordMeter, passwordLongEnough } from "./PasswordMeter";
import { useFocusRequest, useForm, refusalText } from "./use-form";

/** A new password from a recovery link. Every other session of the account ends when it is saved. */
export function ResetPage({ token, email, onSignIn }: { token: string; email: string; onSignIn: () => void }) {
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, setError, send } = useForm();
  const field = useRef<HTMLInputElement>(null);
  const focus = useFocusRequest();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !passwordLongEnough(password)) return;
    const result = await send(() => identityPost("/api/identity/recovery/complete", { token, password }));
    if (result.ok) return setDone(true);
    setPassword("");
    setError(refusalText(result.refusal));
    focus(field);
  }

  if (done) {
    return (
      <IdentityShell>
        <p role="status" className="text-[16px] text-ink">{t("identity.reset.done")}</p>
        <button type="button" onClick={onSignIn} className={`${primaryButton} mt-6`}>{t("identity.link.signIn")}</button>
      </IdentityShell>
    );
  }
  return (
    <IdentityShell>
      <h1 className="text-[20px] font-semibold text-ink">{t("identity.reset.title")}</h1>
      <p className="mt-2 text-[14px] text-ink-secondary" dir="auto">{t("identity.reset.for", { email })}</p>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1">
          <TextField ref={field} variant="password" label={t("identity.field.newPassword")} value={password} onChange={setPassword} autoComplete="new-password" name="new-password" error={error} disabled={busy} />
          <PasswordMeter value={password} />
        </div>
        <button type="submit" disabled={busy || !passwordLongEnough(password)} className={primaryButton}>{t(busy ? "identity.reset.busy" : "identity.reset.submit")}</button>
      </form>
    </IdentityShell>
  );
}
