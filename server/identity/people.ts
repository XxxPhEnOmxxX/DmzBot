// The people of server mode. Every change and its audit line share one transaction, so two changes at once cannot slip
// past the rule that keeps an administrator.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { MfaException, PersonPatch, PersonState } from "../../shared/identity/types.ts";
import { isAdministrative } from "../../shared/identity/permissions.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { authorityOf, keepingAManager, mayActOn, mayAssign } from "./delegation.ts";
import { ProfileError, getProfile } from "./profiles.ts";
import { canonicalLanguage } from "../language.ts";

export interface Person {
  id: string;
  email: string;
  name: string;
  /** Null for a person without one: such a person holds no permission. The owner's is `owner`. */
  profileId: string | null;
  state: PersonState;
  mfaException: MfaException;
  language: string;
}

export const isOwner = (person: Pick<Person, "profileId">): boolean => person.profileId === "owner";

export type PeopleRefusal = "email" | "exists" | "missing" | "owner" | "exception" | "last-manager" | "grant" | "above" | "self";

const REFUSALS: Record<PeopleRefusal, string> = {
  email: "that is not an e-mail address",
  exists: "there is already an account with that address",
  missing: "there is no such person",
  owner: "the owner cannot be demoted or disabled",
  exception: "only someone without administrative permissions can have a verification exception",
  "last-manager": "someone besides the owner must keep managing people and profiles",
  grant: "that profile has permissions you do not have",
  above: "that person has permissions you do not have",
  self: "you cannot change your own profile, verification exception or state",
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

const COLUMNS = "id, email, name, profile_id AS profileId, state, mfa_exception AS mfaException, language";
const one = (db: DatabaseSync, where: string, value: string) =>
  (db.prepare(`SELECT ${COLUMNS} FROM people WHERE ${where} = ?`).get(value) ?? null) as Person | null;

export const getPerson = (db: DatabaseSync, id: string): Person | null => one(db, "id", id);
/** `people.role` marks the owner and nothing else. */
export const findOwner = (db: DatabaseSync): Person | null => one(db, "role", "owner");
export function findPerson(db: DatabaseSync, email: string): Person | null {
  const normalized = normalizeEmail(email);
  return normalized ? one(db, "email", normalized) : null;
}

export function createPerson(
  db: DatabaseSync,
  input: { email: string; profileId: string; state: PersonState; name?: string; language?: string },
  actor: string,
  now: number = Date.now(),
): Person {
  const email = normalizeEmail(input.email);
  if (!email) throw new PeopleError("email");
  return withTransaction(db, () => {
    if (one(db, "email", email)) throw new PeopleError("exists");
    if (!getProfile(db, input.profileId)) throw new PeopleError("missing");
    const id = randomUUID();
    db.prepare("INSERT INTO people (id, email, name, role, state, language, profile_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, email, input.name ?? "", input.profileId === "owner" ? "owner" : "member", input.state, input.language ?? "", input.profileId, now, now);
    appendAudit(db, { actor, event: "person.created", target: id, details: { profile: input.profileId, state: input.state } }, now);
    return getPerson(db, id)!;
  });
}

/** Whether the profile holds any administrative permission: then the code is always asked and no exception applies. */
export function holdsAdministrative(db: DatabaseSync, profileId: string | null): boolean {
  const profile = profileId ? getProfile(db, profileId) : null;
  return profile ? [...profile.permissions].some(isAdministrative) : false;
}

/** The refusal an action by `actor` on `personId` meets, or null: the owner is out of reach, nobody acts on themselves,
 * and only on someone with no permission above one's own. */
export function refusalOn(db: DatabaseSync, actor: string, personId: string): "missing" | "owner" | "self" | "above" | null {
  const person = getPerson(db, personId);
  if (!person) return "missing";
  if (isOwner(person)) return "owner";
  if (actor === personId) return "self";
  return mayActOn(authorityOf(db, actor), personId, person.profileId ? getProfile(db, person.profileId) : null) ? null : "above";
}

export function revokeScriptTokens(db: DatabaseSync, personId: string, now: number): void {
  db.prepare("UPDATE script_tokens SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL").run(now, personId);
}

/** Changes a person's profile, verification exception or state. Disabling ends their sessions, tokens, links and codes; a
 * new profile ends their sessions, tokens, codes and reset links. */
export function changePerson(
  db: DatabaseSync,
  actor: string,
  id: string,
  patch: Omit<PersonPatch, "role"> & { profileId?: string },
  now: number = Date.now(),
  ipPrefix?: string,
): Person {
  try {
    return keepingAManager(db, () => {
      const before = getPerson(db, id);
      if (!before) throw new PeopleError("missing");
      if (isOwner(before)) throw new PeopleError("owner");
      if (actor === id) throw new PeopleError("self");
      const by = authorityOf(db, actor);
      if (!mayActOn(by, id, before.profileId ? getProfile(db, before.profileId) : null)) throw new PeopleError("above");
      const profileId = patch.profileId ?? before.profileId;
      const profileChanged = profileId !== before.profileId;
      if (profileChanged) {
        const target = profileId ? getProfile(db, profileId) : null;
        if (!target) throw new PeopleError("missing");
        if (!mayAssign(by, target)) throw new PeopleError("grant");
      }
      let state = patch.state ?? before.state;
      if (patch.state === "active") {
        const hasPassword = db.prepare("SELECT 1 FROM passwords WHERE person_id = ?").get(id) !== undefined;
        state = before.state === "disabled" && hasPassword ? "active" : before.state === "disabled" ? "invited" : before.state;
      }
      const administrative = holdsAdministrative(db, profileId);
      if (patch.mfaException !== undefined && administrative) throw new PeopleError("exception");
      const mfaException = administrative ? "follow" : (patch.mfaException ?? before.mfaException);
      db.prepare("UPDATE people SET role = 'member', profile_id = ?, state = ?, mfa_exception = ?, updated_at = ? WHERE id = ?").run(profileId, state, mfaException, now, id);
      const ending = state === "disabled" || profileChanged;
      if (ending) {
        db.prepare("UPDATE sessions SET ended_at = ?, end_reason = ? WHERE person_id = ? AND ended_at IS NULL")
          .run(now, state === "disabled" ? "session_revoked" : "session_role_changed", id);
        revokeScriptTokens(db, id, now);
        // What was sent before the change must not work after it: a reset link would otherwise set the password of
        // someone who now holds more. A pending invitation survives a new profile.
        db.prepare("DELETE FROM challenges WHERE person_id = ? AND used_at IS NULL").run(id);
        db.prepare(`DELETE FROM links WHERE person_id = ? AND used_at IS NULL${state === "disabled" ? "" : " AND kind = 'reset'"}`).run(id);
        if (state === "disabled") db.prepare("DELETE FROM messenger_codes WHERE person_id = ? AND used_at IS NULL").run(id);
      }
      const details = {
        ...(profileChanged ? { profile: profileId } : {}),
        ...(state !== before.state ? { state } : {}),
        ...(mfaException !== before.mfaException ? { mfaException } : {}),
      };
      if (Object.keys(details).length) appendAudit(db, { actor, event: "person.changed", target: id, ipPrefix, details }, now);
      return getPerson(db, id)!;
    });
  } catch (error) {
    if (error instanceof ProfileError && error.code === "last-manager") throw new PeopleError("last-manager");
    throw error;
  }
}

/** The account's language: their screen follows it and their e-mails are written in it; empty is automatic. */
export function setLanguage(db: DatabaseSync, id: string, language: string): void {
  db.prepare("UPDATE people SET language = ? WHERE id = ?").run(canonicalLanguage(language), id);
}

/** The profile the pending owner had before `owner create` picked their account; absent when it made the account. */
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
      else {
        // A company profile that has since gone leaves the person a Member.
        const back = typeof previous === "string" && getProfile(db, previous) ? previous : "member";
        db.prepare("UPDATE people SET role = 'member', profile_id = ?, updated_at = ? WHERE id = ?").run(back, now, current.id);
      }
      appendAudit(db, { actor: "cli", event: "owner.replaced", target: current.id }, now);
    }
    db.prepare("DELETE FROM settings WHERE key = ?").run(PREVIOUS_ROLE);
    if (!target) return createPerson(db, { email, profileId: "owner", state: "invited" }, "cli", now);
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(PREVIOUS_ROLE, target.profileId ?? "member");
    db.prepare("UPDATE people SET role = 'owner', profile_id = 'owner', state = 'invited', mfa_exception = 'follow', updated_at = ? WHERE id = ?").run(now, target.id);
    appendAudit(db, { actor: "cli", event: "person.changed", target: target.id, details: { profile: "owner" } }, now);
    return getPerson(db, target.id)!;
  });
}
