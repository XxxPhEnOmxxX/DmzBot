import { useState } from "react";

import { t } from "@/lib/i18n";
import { identityPost } from "./identity-api";
import { IdentityShell, primaryButton } from "./IdentityShell";
import { useForm } from "./use-form";

const ACTIONS = {
  unlock: { path: "/api/identity/unlock", title: "identity.unlock.title", button: "identity.unlock.submit", done: "identity.unlock.done" },
  "email-confirm": { path: "/api/identity/email/confirm", title: "identity.confirm.title", button: "identity.confirm.submit", done: "identity.confirm.done" },
} as const;

/** A link that does one thing on a press: unlock an account, confirm a new email. Opening the page does nothing, so a mail
 * scanner that follows links cannot spend the link. */
export function LinkActionPage({ kind, token, email, onSignIn }: { kind: keyof typeof ACTIONS; token: string; email: string; onSignIn: () => void }) {
  const action = ACTIONS[kind];
  const [done, setDone] = useState(false);
  const { busy, error, setError, send } = useForm();

  async function run() {
    const result = await send(() => identityPost(action.path, { token }));
    if (result.ok) return setDone(true);
    setError(result.refusal.message);
  }

  return (
    <IdentityShell>
      {done ? <p role="status" className="text-[16px] text-ink">{t(action.done)}</p> : (
        <>
          <h1 className="text-[20px] font-semibold text-ink">{t(action.title)}</h1>
          <p className="mt-2 text-[14px] text-ink-secondary" dir="auto">{email}</p>
          {error ? <p role="alert" className="mt-4 text-[13px] text-danger">{error}</p> : null}
          <button type="button" disabled={busy} onClick={() => void run()} className={`${primaryButton} mt-6`}>{t(action.button)}</button>
        </>
      )}
      {done ? <button type="button" onClick={onSignIn} className={`${primaryButton} mt-6`}>{t("identity.link.signIn")}</button> : null}
    </IdentityShell>
  );
}
