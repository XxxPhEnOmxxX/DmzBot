import type { ReactNode } from "react";

import type { Permission } from "../../shared/identity/permissions";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import type { LocaleKey } from "@/locales";
import { useIdentity } from "@/identity/use-identity";
import { useCloudTeamPeople } from "@/state/team-people";

/** What only an admin may use: anyone else reads why instead of controls the server would refuse. A team's member is
 * shown neither: what isn't theirs to change is left out. In server mode the answer is by `permission`, and what the
 * person may not use is left out as well. */
export function AdminOnly({ children, note = "settings.adminOnly.change", permission = "server.manage" }: { children: ReactNode; note?: LocaleKey; permission?: Permission }) {
  const team = useCloudTeamPeople() !== null;
  const server = useIdentity().status === "server";
  if (useCan(permission) !== false) return children;
  return team || server ? null : <p data-admin-only className="text-[13px] text-ink-secondary">{t(note)}</p>;
}
