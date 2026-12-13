// Settings → Audit, in server mode: the sign-in and account events, then what was done on the server.
import { ActivitySection } from "@/components/ActivitySection";
import { IdentityAudit } from "@/identity/IdentityAudit";
import { t } from "@/lib/i18n";

export function AuditSettingsPage() {
  return <><IdentityAudit /><ActivitySection label={t("identity.audit.serverActivity")} /></>;
}
