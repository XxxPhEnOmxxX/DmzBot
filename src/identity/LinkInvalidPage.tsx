import { t } from "@/lib/i18n";
import { IdentityShell, primaryButton } from "./IdentityShell";

/** A link that expired, was used, or never was. One line, one way out. */
export function LinkInvalidPage({ onSignIn }: { onSignIn: () => void }) {
  return (
    <IdentityShell>
      <p role="status" className="text-[16px] text-ink">{t("identity.link.invalid")}</p>
      <button type="button" onClick={onSignIn} className={`${primaryButton} mt-6`}>{t("identity.link.signIn")}</button>
    </IdentityShell>
  );
}
