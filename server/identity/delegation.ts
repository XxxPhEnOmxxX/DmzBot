// Who may give, change or reach what (spec: regras de delegação). The owner, the command line and the system are not
// bound by the first three rules; nobody reaches the owner, and nobody changes themselves.
import type { DatabaseSync } from "node:sqlite";

import { holdsAll, type Permission } from "../../shared/identity/permissions.ts";
import { withTransaction } from "./db.ts";
import { getPerson, type Person } from "./people.ts";
import { ProfileError, getProfile, type Profile } from "./profiles.ts";

export interface Authority {
  id: string;
  unlimited: boolean;
  /** The profile as stored, with no discount for what waits on the next deliveries. */
  permissions: ReadonlySet<Permission>;
}

export function authorityOf(db: DatabaseSync, actor: string): Authority {
  if (actor === "cli" || actor === "system") return { id: actor, unlimited: true, permissions: new Set() };
  const person = getPerson(db, actor);
  if (!person || person.state !== "active") return { id: actor, unlimited: false, permissions: new Set() };
  if (person.profileId === "owner") return { id: actor, unlimited: true, permissions: new Set() };
  const profileId = db.prepare("SELECT profile_id FROM people WHERE id = ?").get(actor)?.profile_id as string | null | undefined;
  const profile = profileId ? getProfile(db, profileId) : null;
  return { id: actor, unlimited: false, permissions: profile?.permissions ?? new Set() };
}

/** Whether the actor holds the permission as the profile stands: the owner, the command line and the system hold all. */
export const holds = (by: Authority, permission: Permission): boolean => by.unlimited || by.permissions.has(permission);

/** Rule 1: only a profile whose permissions the actor all has, and never the Owner profile. */
export const mayAssign = (by: Authority, profile: Profile): boolean =>
  profile.kind !== "owner" && (by.unlimited || holdsAll(by.permissions, profile.permissions));

/** Rules 2, 4 and 6: someone with no permission above the actor's, never the owner, never the actor. */
export function mayActOn(by: Authority, personId: string, profile: Profile | null): boolean {
  if (by.id === personId || profile?.kind === "owner") return false;
  return by.unlimited || holdsAll(by.permissions, profile?.permissions ?? []);
}

/** Rule 3: a profile whose permissions the actor holds, before and after the change. */
export const mayEdit = (by: Authority, profile: Profile, next: Iterable<Permission>): boolean =>
  profile.kind !== "owner" && (by.unlimited || (holdsAll(by.permissions, profile.permissions) && holdsAll(by.permissions, next)));

const MANAGERS = `SELECT count(*) AS n FROM people p WHERE p.state = 'active' AND p.role <> 'owner' AND p.profile_id IS NOT NULL
  AND (SELECT count(*) FROM profile_permissions pp WHERE pp.profile_id = p.profile_id AND pp.permission IN ('people.manage', 'profiles.manage')) = 2`;

/** Runs `change` in a transaction and refuses it (`last-manager`) when it leaves nobody besides the owner managing people
 * and profiles, unless nobody did before, or the active owner is the only active person left. */
export function keepingAManager<T>(db: DatabaseSync, change: () => T): T {
  return withTransaction(db, () => {
    const before = Number(db.prepare(MANAGERS).get()!.n);
    const result = change();
    if (before > 0 && Number(db.prepare(MANAGERS).get()!.n) === 0) {
      const others = Number(db.prepare("SELECT count(*) AS n FROM people WHERE state = 'active' AND role <> 'owner'").get()!.n);
      const ownerActive = Number(db.prepare("SELECT count(*) AS n FROM people WHERE state = 'active' AND role = 'owner'").get()!.n) > 0;
      if (others > 0 || !ownerActive) throw new ProfileError("last-manager");
    }
    return result;
  });
}

/** The active people holding the permission, and the active owner, who holds all. */
export function peopleWith(db: DatabaseSync, permission: Permission, except?: string): Person[] {
  const ids = db.prepare(
    `SELECT p.id FROM people p WHERE p.state = 'active' AND (p.role = 'owner' OR EXISTS
      (SELECT 1 FROM profile_permissions pp WHERE pp.profile_id = p.profile_id AND pp.permission = ?))`,
  ).all(permission).map((r) => String(r.id));
  return ids.filter((id) => id !== except).map((id) => getPerson(db, id)!);
}
