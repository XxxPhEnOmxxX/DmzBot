import { effectivePermissions, type Permission } from "../../shared/identity/permissions";
import { currentIdentity, useIdentity } from "@/identity/use-identity";

const holds = (given: Permission[], needed: Permission[]) => {
  const held = effectivePermissions(new Set(given));
  return needed.every((permission) => held.has(permission));
};

/** Whether this person may use what `permissions` open (all of them, when the server asks for more than one), by what
 * their profile gives (as the server counts it). `null` until /api/identity/me has answered. */
export function useCan(...permissions: Permission[]): boolean | null {
  const identity = useIdentity();
  return identity.status === "server" ? holds(identity.me.permissions, permissions) : null;
}

/** Both are false until the server has said what this person may do. */
export function useCanCustomizeNewBot(): boolean {
  return useServerGrants("bots.manage");
}

export function useNewBotMenus() {
  const showNewBot = useServerGrants("bots.create");
  const canCustomizeNewBot = useCanCustomizeNewBot();
  return { showNewBot, showTemplateLibrary: canCustomizeNewBot, canCustomizeNewBot };
}

const granted = (identity: ReturnType<typeof currentIdentity>, permission: Permission) =>
  identity.status === "server" && holds(identity.me.permissions, [permission]);

/** Whether this is server mode and the person holds `permission` there: what only server mode opens (never the local). */
export const useServerGrants = (permission: Permission): boolean => granted(useIdentity(), permission);
export const serverGrants = (permission: Permission): boolean => granted(currentIdentity(), permission);

/** For code outside React: whether server mode is known to refuse this person. The local mode never does here. */
export function serverDenies(permission: Permission): boolean {
  const identity = currentIdentity();
  return identity.status === "server" && !holds(identity.me.permissions, [permission]);
}
