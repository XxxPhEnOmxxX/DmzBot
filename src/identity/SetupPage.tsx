import { useRef, useState, type FormEvent } from "react";

import { TextField } from "@/components/TextField";
import { activeLocale, t } from "@/lib/i18n";
import type { SmtpResponse, SmtpSettingsInput } from "../../shared/identity/types";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton } from "./IdentityShell";
import { PasswordMeter, passwordLongEnough } from "./PasswordMeter";
import { SmtpForm } from "./SmtpForm";
import { refusalText, useFocusRequest, useForm } from "./use-form";

type Step = { at: 1 } | { at: 2; smtp: SmtpResponse } | { at: 3; email: string };
const STEPS = 3;

/** The first set-up of a server, from the owner's link: the account, the mail server and the code mailed through it. The
 * token stays in this page's memory; reloading asks the owner to open the link again. */
export function SetupPage({ token, email, serverName, onDone }: { token: string; email: string; serverName: string; onDone: () => void }) {
  const [step, setStep] = useState<Step>({ at: 1 });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const { busy, error, setError, send } = useForm();
  const passwordField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const focus = useFocusRequest();

  async function account(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim() || !passwordLongEnough(password)) return;
    const result = await send(() => identityPost<{ status: "smtp"; email: string; smtp: SmtpResponse }>("/api/identity/setup", { token, name: name.trim(), password, language: activeLocale() }));
    if (result.ok) return setStep({ at: 2, smtp: result.data.smtp });
    setPassword("");
    setError(refusalText(result.refusal));
    focus(passwordField);
  }

  async function mail(settings?: SmtpSettingsInput) {
    const result = await send(() => identityPost<{ status: "code"; email: string }>("/api/identity/setup/smtp", { token, ...(settings ? { smtp: settings } : {}) }));
    if (result.ok) return setStep({ at: 3, email: result.data.email });
    setError(result.refusal.detail ? `${result.refusal.message} ${result.refusal.detail}` : result.refusal.message);
  }

  async function verify(event?: FormEvent, digits = code) {
    event?.preventDefault();
    if (busy || digits.length !== 6) return;
    const result = await send(() => identityPost("/api/identity/setup/code", { token, code: digits }));
    if (result.ok) return onDone();
    setCode("");
    setError(result.refusal.status === 401 ? t("identity.code.wrong") : result.refusal.message);
    focus(codeField);
  }

  return (
    <IdentityShell>
      <p className="text-[12px] font-medium text-ink-secondary">{t("identity.setup.step", { step: step.at, steps: STEPS })}</p>
      <h1 className="mt-1 text-[20px] font-semibold text-ink" dir="auto">{t("identity.setup.title", { server: serverName })}</h1>
      {step.at === 1 ? (
        <form onSubmit={account} className="mt-6 flex flex-col gap-4" noValidate>
          <p className="text-[14px] text-ink-secondary" dir="auto">{t("identity.setup.account", { email })}</p>
          <TextField label={t("identity.field.name")} name="name" value={name} onChange={setName} autoComplete="name" maxLength={80} disabled={busy} />
          <div className="flex flex-col gap-1">
            <TextField ref={passwordField} variant="password" label={t("identity.field.password")} name="new-password" value={password} onChange={setPassword} autoComplete="new-password" disabled={busy} />
            <PasswordMeter value={password} />
          </div>
          {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
          <button type="submit" disabled={busy || !name.trim() || !passwordLongEnough(password)} className={primaryButton}>{t(busy ? "identity.setup.busy" : "identity.setup.continue")}</button>
        </form>
      ) : step.at === 2 ? (
        <div className="mt-6 flex flex-col gap-4">
          <p className="text-[14px] text-ink-secondary">{t(step.smtp.source === "env" ? "identity.setup.mailEnv" : "identity.setup.mail")}</p>
          {step.smtp.source === "env" ? (
            <>
              {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
              <button type="button" disabled={busy} onClick={() => void mail()} className={primaryButton}>{t("identity.setup.sendCode")}</button>
            </>
          ) : (
            <SmtpForm saved={step.smtp.settings} busy={busy} error={error} submitLabel={t("identity.setup.sendCode")} onSubmit={(settings) => void mail(settings)} />
          )}
        </div>
      ) : (
        <form onSubmit={verify} className="mt-6 flex flex-col gap-4" noValidate>
          <p className="text-[14px] text-ink-secondary" dir="auto">{t("identity.code.sent", { email: step.email })}</p>
          <TextField ref={codeField} variant="code" label={t("identity.code.label")} value={code} onChange={setCode} onComplete={(digits) => void verify(undefined, digits)} disabled={busy} />
          {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
          <button type="submit" disabled={busy || code.length !== 6} className={primaryButton}>{t(busy ? "identity.code.busy" : "identity.setup.finish")}</button>
        </form>
      )}
    </IdentityShell>
  );
}
