import { useState, type FormEvent } from "react";

import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton, quietButton } from "./IdentityShell";
import { useForm } from "./use-form";

/** Asks for a link by email. The answer is the same whether or not an account uses the address. */
export function ForgotPage({ serverName, onBack }: { serverName: string; onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, setError, send } = useForm();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !email.trim()) return;
    const result = await send(() => identityPost("/api/identity/recovery", { email: email.trim() }));
    if (result.ok) return setSent(true);
    setError(result.refusal.message);
  }

  return (
    <IdentityShell>
      <h1 className="text-[20px] font-semibold text-ink" dir="auto">{t("identity.forgot.title", { server: serverName })}</h1>
      {sent ? (
        <p role="status" className="mt-4 text-[14px] text-ink">{t("identity.forgot.sent")}</p>
      ) : (
        <form onSubmit={submit} className="mt-6 flex flex-col gap-4" noValidate>
          <TextField variant="email" label={t("identity.field.email")} value={email} onChange={setEmail} autoComplete="email" name="email" disabled={busy} />
          {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
          <button type="submit" disabled={busy} className={primaryButton}>{t(busy ? "identity.forgot.busy" : "identity.forgot.submit")}</button>
        </form>
      )}
      <button type="button" onClick={onBack} className={`${quietButton} mt-4`}>{t("identity.forgot.back")}</button>
    </IdentityShell>
  );
}
