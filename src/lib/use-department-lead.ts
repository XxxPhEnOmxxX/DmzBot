import { useCallback } from "react";

import { useStoreSelector } from "@/state/store-select";
import { useSessionEmail } from "./default-bot";
import { leadsDepartment, onDepartmentList } from "./department-people";
import { useCan } from "./use-permission";

/** Whether the person signed in may look after a named department (its people, its bots, its brief): whoever manages bots any
 * department, and a Lead their own (server/department-access.ts decides; this only chooses what to show). */
export function useDepartmentManageCheck(): (section?: string | null) => boolean {
  const canManageBots = useCan("bots.manage") === true;
  const email = useSessionEmail();
  const members = useStoreSelector((state) => state.departmentMeta.members);
  return useCallback((section?: string | null) => canManageBots || Boolean(section && leadsDepartment(members[section], email)), [canManageBots, members, email]);
}

/** Whether the person signed in may open a department's own group: whoever manages bots, and anyone on its people list
 * (server/department-access.ts mayOpenDepartmentGroup decides). */
export function useDepartmentOpenCheck(): (section: string) => boolean {
  const canManageBots = useCan("bots.manage") === true;
  const email = useSessionEmail();
  const members = useStoreSelector((state) => state.departmentMeta.members);
  return useCallback((section: string) => canManageBots || onDepartmentList(members[section], email), [canManageBots, members, email]);
}
