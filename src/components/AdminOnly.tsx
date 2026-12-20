import type { ReactNode } from "react";

import type { Permission } from "../../shared/identity/permissions";
import { useCan } from "@/lib/use-permission";

/** What only an admin may use: left out until the server has said this person holds `permission`. */
export function AdminOnly({ children, permission = "server.manage" }: { children: ReactNode; permission?: Permission }) {
  return useCan(permission) === true ? children : null;
}
