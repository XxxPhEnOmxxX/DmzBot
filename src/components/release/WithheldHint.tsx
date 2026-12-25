import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";

/** Why a bot has no switch for a resource of the company, and who changes that. */
export function WithheldHint() {
  return <span data-withheld>{t(useCan("connectors.manage") === true ? "release.releaseInApps" : "release.askAdmin")}</span>;
}
