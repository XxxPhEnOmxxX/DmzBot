import { useRef, useState, type FormEvent } from "react";

import { TextField } from "@/components/TextField";
import { activeLocale, t } from "@/lib/i18n";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton, quietButton } from "./IdentityShell";
import { useFocusRequest, useForm } from "./use-form";

export interface CodeChallenge { challengeId: string; email: string }

interface Props {
  serverName: string;
  onDone: () => void;
  onCode: (challenge: CodeChallenge) => void;
  onForgot: () => void;
  initialEmail?: string;
  /** This tab was signed in and the server no longer says so. */
  ended?: boolean;
}

/** Sign in with an email and a password. A wrong email, a wrong password and a blocked account read the same. */
export function SignInPage({ serverName, onDone, onCode, onForgot, initialEmail = "", ended = false }: Props) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const { busy, error, setError, send } = useForm();
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const focus = useFocusRequest();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !email.trim() || !password) return;
    const result = await send(() => identityPost<{ status: "done" } | { status: "code"; challengeId: string; email: string }>(
      "/api/identity/sign-in", { email: email.trim(), password, language: activeLocale() }));
    if (result.ok) {
      if (result.data.status === "code") onCode({ challengeId: result.data.challengeId, email: result.data.email });
      else onDone();
      return;
    }
    setPassword("");
    setError(result.refusal.status === 401 ? t("identity.signIn.failed") : result.refusal.message);
    focus(result.refusal.status === 401 || !email.trim() ? passwordField : emailField);
  }

  return (
    <IdentityShell>
      <h1 className="text-[20px] font-semibold text-ink" dir="auto">{t("identity.signIn.title", { server: serverName })}</h1>
      {ended ? <p role="status" className="mt-2 text-[13px] text-ink-secondary">{t("identity.signIn.ended")}</p> : null}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4" noValidate>
        <TextField ref={emailField} variant="email" label={t("identity.field.email")} value={email} onChange={setEmail} autoComplete="email" name="email" disabled={busy} />
        <TextField ref={passwordField} variant="password" label={t("identity.field.password")} value={password} onChange={setPassword} autoComplete="current-password" name="password" disabled={busy} />
        {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
        <button type="submit" disabled={busy} className={primaryButton}>{t(busy ? "identity.signIn.busy" : "identity.signIn.submit")}</button>
        <button type="button" onClick={onForgot} disabled={busy} className={quietButton}>{t("identity.signIn.forgot")}</button>
      </form>
    </IdentityShell>
  );
}
