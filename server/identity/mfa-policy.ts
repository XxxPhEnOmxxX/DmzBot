// Who is asked for an e-mail code: whoever holds an administrative permission always; the rest by the rule of their
// profile or an exception of their own.
import type { DatabaseSync } from "node:sqlite";

import { isAdministrative } from "../../shared/identity/permissions.ts";
import type { MfaReason } from "../../shared/identity/types.ts";
import type { Person } from "./people.ts";
import { getProfile } from "./profiles.ts";

/** The Member profile's own rule; the old server-wide switch lives on only as this, until task 5 removes it. */
export const mfaForMembers = (db: DatabaseSync): boolean => db.prepare("SELECT requires_code FROM profiles WHERE id = 'member'").get()?.requires_code === 1;

export function mfaRequirement(
  db: DatabaseSync,
  person: Pick<Person, "profileId" | "mfaException">,
): { required: boolean; reason: MfaReason | null } {
  const profile = person.profileId ? getProfile(db, person.profileId) : null;
  // No profile is a person who can do nothing: the code is the safe side.
  if (!profile) return { required: true, reason: "profile" };
  if ([...profile.permissions].some(isAdministrative)) return { required: true, reason: "permissions" };
  if (person.mfaException === "always") return { required: true, reason: "exception" };
  if (person.mfaException === "follow" && profile.requiresCode) return { required: true, reason: "profile" };
  return { required: false, reason: null };
}
