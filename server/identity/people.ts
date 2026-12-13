// The people of server mode. Every change and its audit line share one transaction, so two changes at once cannot slip
// past the rule that keeps an administrator.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { MfaException, PersonPatch, PersonState, Role } from "../../shared/identity/types.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";

export interface Person {
  id: string;
  email: string;
  name: string;
  role: Role;
  state: PersonState;
  mfaException: MfaException;
  language: string;
}

export type PeopleRefusal = "email" | "exists" | "missing" | "owner" | "exception" | "last-admin";

const REFUSALS: Record<PeopleRefusal, string> = {
  email: "that is not an e-mail address",
  exists: "there is already an account with that address",
  missing: "there is no such person",
  owner: "the owner cannot be demoted or disabled",
  exception: "only a member can have a verification exception",
  "last-admin": "this would leave no active administrator",
};

export class PeopleError extends Error {
  readonly code: PeopleRefusal;
  // No parameter properties: Node's strip-only TypeScript mode only erases types.
  constructor(code: PeopleRefusal) {
    super(REFUSALS[code]);
    this.name = "PeopleError";
    this.code = code;
  }
}

const ADDRESS = /^[^\s,;<>()"@\p{Cc}]+@[^\s,;<>()"@\p{Cc}]+$/u;

/** The address as accounts compare it, or null when it is not one. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().normalize("NFC").toLowerCase();
  return email.length <= 254 && ADDRESS.test(email) ? email : null;
}

const COLUMNS = "id, email, name, role, state, mfa_exception AS mfaException, language";
const one = (db: DatabaseSync, where: string, value: string) =>
  (db.prepare(`SELECT ${COLUMNS} FROM people WHERE ${where} = ?`).get(value) ?? null) as Person | null;

export const getPerson = (db: DatabaseSync, id: string): Person | null => one(db, "id", id);
export const findOwner = (db: DatabaseSync): Person | null => one(db, "role", "owner");
export function findPerson(db: DatabaseSync, email: string): Person | null {
  const normalized = normalizeEmail(email);
  return normalized ? one(db, "email", normalized) : null;
}

export function createPerson(
  db: DatabaseSync,
  input: { email: string; role: Role; state: PersonState; name?: string; language?: string },
  actor: string,
  now: number = Date.now(),
): Person {
  const email = normalizeEmail(input.email);
  if (!email) throw new PeopleError("email");
  return withTransaction(db, () => {
    if (one(db, "email", email)) throw new PeopleError("exists");
    const id = randomUUID();
    // Until the profiles take over (task 3), the role names the factory profile.
    db.prepare("INSERT INTO people (id, email, name, role, state, language, profile_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, email, input.name ?? "", input.role, input.state, input.language ?? "en", input.role, now, now);
    appendAudit(db, { actor, event: "person.created", target: id, details: { role: input.role, state: input.state } }, now);
    return getPerson(db, id)!;
  });
}

const activePeople = (db: DatabaseSync, role?: Role): number =>
  Number(db.prepare(`SELECT count(*) AS n FROM people WHERE state = 'active' AND role ${role ? "= ?" : "<> 'owner'"}`).get(...(role ? [role] : []))!.n);

/** Changes a person's role, verification exception or state. Disabling ends their sessions, tokens, links and codes; a
 * new role ends their sessions, tokens, codes and reset links. */
export function changePerson(db: DatabaseSync, actor: string, id: string, patch: PersonPatch, now: number = Date.now(), ipPrefix?: string): Person {
  return withTransaction(db, () => {
    const before = getPerson(db, id);
    if (!before) throw new PeopleError("missing");
    const role = patch.role ?? before.role;
    let state = patch.state ?? before.state;
    if (patch.state === "active") {
      const hasPassword = db.prepare("SELECT 1 FROM passwords WHERE person_id = ?").get(id) !== undefined;
      state = before.state === "disabled" && hasPassword ? "active" : before.state === "disabled" ? "invited" : before.state;
    }
    if (before.role === "owner" && (role !== "owner" || state === "disabled")) throw new PeopleError("owner");
    if (patch.mfaException !== undefined && role !== "member") throw new PeopleError("exception");
    const mfaException = role === "member" ? (patch.mfaException ?? before.mfaException) : "follow";
    db.prepare("UPDATE people SET role = ?, profile_id = ?, state = ?, mfa_exception = ?, updated_at = ? WHERE id = ?").run(role, role, state, mfaException, now, id);
    // Counted after the change, inside its transaction: refused when it takes away the last active admin while anyone
    // else is still active, or while there is no active owner to administer the install.
    const tookAnAdmin = before.role === "admin" && before.state === "active" && (role !== "admin" || state !== "active");
    if (tookAnAdmin && activePeople(db, "admin") === 0 && (activePeople(db) > 0 || activePeople(db, "owner") === 0)) {
      throw new PeopleError("last-admin");
    }
    if (state === "disabled" || role !== before.role) {
      db.prepare("UPDATE sessions SET ended_at = ?, end_reason = ? WHERE person_id = ? AND ended_at IS NULL")
        .run(now, state === "disabled" ? "session_revoked" : "session_role_changed", id);
    }
    if (state === "disabled" || role !== before.role) db.prepare("UPDATE script_tokens SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL").run(now, id);
    // What was sent before the change must not work after it: a member's reset link would otherwise set an admin's
    // password by e-mail. A pending invitation survives a new role.
    if (state === "disabled" || role !== before.role) {
      db.prepare("DELETE FROM challenges WHERE person_id = ? AND used_at IS NULL").run(id);
      db.prepare(`DELETE FROM links WHERE person_id = ? AND used_at IS NULL${state === "disabled" ? "" : " AND kind = 'reset'"}`).run(id);
    }
    const details = {
      ...(role !== before.role ? { role } : {}),
      ...(state !== before.state ? { state } : {}),
      ...(mfaException !== before.mfaException ? { mfaException } : {}),
    };
    if (Object.keys(details).length) appendAudit(db, { actor, event: "person.changed", target: id, ipPrefix, details }, now);
    return getPerson(db, id)!;
  });
}

/** The language of the person's app, recorded so their e-mails are written in it. */
export function setLanguage(db: DatabaseSync, id: string, language: string): void {
  db.prepare("UPDATE people SET language = ? WHERE id = ?").run(language, id);
}

/** The role the pending owner had before `owner create` picked their account; absent when it made the account. */
const PREVIOUS_ROLE = "owner_previous_role";

/** Makes `email` the owner who has yet to finish the setup, for the command line. A pending owner under another address
 * goes back to what it was, or goes away if this command had made it: it never signed in. */
export function setPendingOwner(db: DatabaseSync, email: string, now: number = Date.now()): Person {
  return withTransaction(db, () => {
    const current = findOwner(db);
    const target = findPerson(db, email);
    if (current && current.id === target?.id) return current;
    if (current) {
      const previous = db.prepare("SELECT value FROM settings WHERE key = ?").get(PREVIOUS_ROLE)?.value;
      for (const table of ["links", "passwords", "challenges"]) db.prepare(`DELETE FROM ${table} WHERE person_id = ?`).run(current.id);
      if (previous === undefined) db.prepare("DELETE FROM people WHERE id = ?").run(current.id);
      else db.prepare("UPDATE people SET role = ?, profile_id = ?, updated_at = ? WHERE id = ?").run(previous, previous, now, current.id);
      appendAudit(db, { actor: "cli", event: "owner.replaced", target: current.id }, now);
    }
    db.prepare("DELETE FROM settings WHERE key = ?").run(PREVIOUS_ROLE);
    if (!target) return createPerson(db, { email, role: "owner", state: "invited" }, "cli", now);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(PREVIOUS_ROLE, target.role);
    db.prepare("UPDATE people SET role = 'owner', profile_id = 'owner', state = 'invited', mfa_exception = 'follow', updated_at = ? WHERE id = ?").run(now, target.id);
    appendAudit(db, { actor: "cli", event: "person.changed", target: target.id, details: { role: "owner" } }, now);
    return getPerson(db, target.id)!;
  });
}
