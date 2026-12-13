// Security: a sensitive action the server refuses with `reauth_required` asks for the password again (and the code, when
// the server wants one), then repeats the action. The session stays; only the fresh proof is asked.
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";

import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { identityPost, type Result } from "./identity-api";

type Step = { at: "password" } | { at: "code"; challengeId: string; email: string };

function Dialog({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [step, setStep] = useState<Step>({ at: "password" });
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !value) return;
    setBusy(true);
    setError(null);
    const result = step.at === "password"
      ? await identityPost<{ status: string; challengeId?: string; email?: string }>("/api/identity/reauth", { password: value })
      : await identityPost<{ status: string }>("/api/identity/reauth/code", { challengeId: step.challengeId, code: value });
    setBusy(false);
    if (!result.ok) { setError(result.refusal.message); setValue(""); return; }
    const data = result.data as { status: string; challengeId?: string; email?: string };
    if (data.status === "code" && data.challengeId) { setStep({ at: "code", challengeId: data.challengeId, email: data.email ?? "" }); setValue(""); return; }
    onDone();
  }

  return (
    <SettingsDialog title={t("identity.reauth.title")} onClose={onCancel}
      footer={<>
        <button type="button" className="ui-button ui-button-md rounded-full" onClick={onCancel}>{t("common.cancel")}</button>
        <button type="submit" form="identity-reauth" disabled={busy || !value} className="ui-button ui-button-md ui-button-primary rounded-full">{t("identity.reauth.confirm")}</button>
      </>}>
      <form id="identity-reauth" onSubmit={(event) => void submit(event)} className="flex flex-col gap-3" noValidate>
        <p className="text-[13px] leading-[18px] text-ink-secondary">{step.at === "password" ? t("identity.reauth.passwordHelp") : t("identity.reauth.codeHelp", { email: step.email })}</p>
        {step.at === "password"
          ? <TextField label={t("identity.field.password")} variant="password" value={value} onChange={setValue} autoComplete="current-password" error={error} disabled={busy} />
          : <TextField label={t("identity.code.label")} variant="code" value={value} onChange={setValue} autoComplete="one-time-code" error={error} disabled={busy} />}
      </form>
    </SettingsDialog>
  );
}

/** `ask(run)` runs a request and, when it answers `reauth_required`, shows the dialog and runs it once more after the
 * proof. A person who cancels gets the first refusal back. Render `dialog` once in the page. */
export function useReauth(): { ask: <T>(run: () => Promise<Result<T>>) => Promise<Result<T>>; dialog: ReactNode } {
  const [open, setOpen] = useState(false);
  const waiting = useRef<((proved: boolean) => void) | null>(null);
  const ask = useCallback(async <T,>(run: () => Promise<Result<T>>): Promise<Result<T>> => {
    const first = await run();
    if (first.ok || first.refusal.code !== "reauth_required") return first;
    const proved = await new Promise<boolean>((resolve) => { waiting.current = resolve; setOpen(true); });
    return proved ? run() : first;
  }, []);
  const finish = (proved: boolean) => { setOpen(false); waiting.current?.(proved); waiting.current = null; };
  return { ask, dialog: open ? <Dialog onDone={() => finish(true)} onCancel={() => finish(false)} /> : null };
}
