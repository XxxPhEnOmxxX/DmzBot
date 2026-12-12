import { useEffect, useRef, useState, type FormEvent } from "react";

import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton, quietButton } from "./IdentityShell";
import { useFocusRequest, useForm } from "./use-form";

const RESEND_SECONDS = 60;

interface Props {
  challengeId: string;
  /** Masked by the server. */
  email: string;
  onDone: () => void;
  onBack: () => void;
}

/** The six digits mailed after the password. */
export function CodePage({ challengeId, email, onDone, onBack }: Props) {
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(RESEND_SECONDS);
  const { busy, error, setError, send } = useForm();
  const field = useRef<HTMLInputElement>(null);
  const focus = useFocusRequest();

  // The count is drawn for the eye and hidden from screen readers; they hear only when resending opens.
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  async function verify(digits: string) {
    if (busy || digits.length !== 6) return;
    const result = await send(() => identityPost("/api/identity/sign-in/code", { challengeId, code: digits }));
    if (result.ok) return onDone();
    setCode("");
    setError(result.refusal.status === 401 ? t("identity.code.wrong") : result.refusal.message);
    focus(field);
  }

  async function resend() {
    setError(null);
    const result = await send(() => identityPost("/api/identity/sign-in/code/resend", { challengeId }));
    if (result.ok) return setLeft(RESEND_SECONDS);
    if (result.refusal.retryAfter) setLeft(result.refusal.retryAfter);
    setError(result.refusal.message);
  }

  const submit = (event: FormEvent) => { event.preventDefault(); void verify(code); };

  return (
    <IdentityShell>
      <h1 className="text-[20px] font-semibold text-ink">{t("identity.code.title")}</h1>
      <p className="mt-2 text-[14px] text-ink-secondary" dir="auto">{t("identity.code.sent", { email })}</p>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4" noValidate>
        <TextField ref={field} variant="code" label={t("identity.code.label")} value={code} onChange={setCode} onComplete={(digits) => void verify(digits)} disabled={busy} />
        {error ? <p role="alert" className="text-[13px] text-danger">{error}</p> : null}
        <button type="submit" disabled={busy || code.length !== 6} className={primaryButton}>{t(busy ? "identity.code.busy" : "identity.code.submit")}</button>
        <div className="flex items-center gap-2">
          <button type="button" disabled={busy || left > 0} onClick={() => void resend()} className="ui-button ui-button-md flex-1">{t("identity.code.resend")}</button>
          {left > 0 ? <span data-resend-count aria-hidden="true" className="min-w-[3.5rem] text-[13px] tabular-nums text-ink-secondary">{t("identity.code.resendIn", { seconds: left })}</span> : null}
        </div>
        <span role="status" className="sr-only">{left > 0 ? "" : t("identity.code.canResend")}</span>
        <button type="button" onClick={onBack} disabled={busy} className={quietButton}>{t("identity.code.other")}</button>
      </form>
    </IdentityShell>
  );
}
