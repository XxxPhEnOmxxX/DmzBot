import { effectivePermissions, type Permission } from "../../shared/identity/permissions";
import { currentIdentity, useIdentity } from "@/identity/use-identity";
import { usePerPerson } from "@/state/per-person";
import { useOwnerOrAdmin } from "./use-owner-or-admin";

const holds = (given: Permission[], needed: Permission[]) => {
  const held = effectivePermissions(new Set(given));
  return needed.every((permission) => held.has(permission));
};

/** Whether this person may use what `permissions` open (all of them, when the server asks for more than one): in server
 * mode by what their profile gives (as the server counts it), in the local mode by the old owner-or-admin answer. `null`
 * while that is still being read. */
export function useCan(...permissions: Permission[]): boolean | null {
  const identity = useIdentity();
  const ownerOrAdmin = useOwnerOrAdmin();
  // Until the first answer, the scope speaks: the server decides anyway, and the local mode never waits on /me.
  if (identity.status === "server") return holds(identity.me.permissions, permissions);
  return ownerOrAdmin;
}

export function useCanCustomizeNewBot(): boolean {
  const perPerson = usePerPerson();
  const managesBots = useCan("bots.manage");
  return !perPerson || managesBots === true;
}

export function useNewBotMenus(teamSettingsAllowed: boolean | null, hasTeam: boolean) {
  const perPerson = usePerPerson();
  const canCreateBot = useCan("bots.create");
  const canCustomizeNewBot = useCanCustomizeNewBot();
  return {
    showNewBot: perPerson ? canCreateBot === true : teamSettingsAllowed !== false || hasTeam,
    showTemplateLibrary: perPerson ? canCustomizeNewBot : teamSettingsAllowed !== false,
    canCustomizeNewBot,
  };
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
