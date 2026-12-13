// Who is asked for an e-mail code: the owner and admins always; a member by the server's rule or an exception of their own.
import type { DatabaseSync } from "node:sqlite";

import type { MfaReason } from "../../shared/identity/types.ts";
import type { Person } from "./people.ts";

export const mfaForMembers = (db: DatabaseSync): boolean =>
  db.prepare("SELECT value FROM settings WHERE key = 'mfa_for_members'").get()?.value === "1";

export function mfaRequirement(
  db: DatabaseSync,
  person: Pick<Person, "role" | "mfaException">,
): { required: boolean; reason: MfaReason | null } {
  if (person.role !== "member") return { required: true, reason: "role" };
  if (person.mfaException === "always") return { required: true, reason: "exception" };
  if (person.mfaException === "follow" && mfaForMembers(db)) return { required: true, reason: "server" };
  return { required: false, reason: null };
}
