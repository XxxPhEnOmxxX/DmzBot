// The profiles of server mode and the permissions each one holds (ADR 0010). Every change and its audit line share one
// transaction, so two saves at once cannot slip past the rule that keeps someone managing people and profiles.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { PERMISSIONS, isAdministrative, type Permission } from "../../shared/identity/permissions.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { authorityOf, keepingAManager, mayEdit } from "./delegation.ts";

export type ProfileKind = "owner" | "admin" | "member" | "custom";

export interface Profile {
  id: string;
  kind: ProfileKind;
  /** Empty on a factory profile: the screen shows the translated name. */
  name: string;
  /** True when stored, or when any permission held is administrative. */
  requiresCode: boolean;
  permissions: ReadonlySet<Permission>;
  updatedAt: number;
}

export interface ProfileInput {
  name: string;
  requiresCode: boolean;
  permissions: readonly Permission[];
}

export type ProfileRefusal = "missing" | "fixed" | "name" | "too-many" | "in-use" | "grant" | "changed" | "last-manager";

const REFUSALS: Record<ProfileRefusal, string> = {
  missing: "there is no such profile",
  fixed: "this profile cannot be changed or deleted",
  name: "the name is empty, too long, already used or reserved",
  "too-many": "there are already 50 profiles",
  "in-use": "people still have this profile",
  grant: "a profile cannot hold a permission you do not have",
  changed: "someone else changed this profile",
  "last-manager": "someone besides the owner must keep managing people and profiles",
};

export class ProfileError extends Error {
  readonly code: ProfileRefusal;
  /** For `in-use`: how many people have the profile. */
  readonly count: number;
  // No parameter properties: Node's strip-only TypeScript mode only erases types.
  constructor(code: ProfileRefusal, count = 0) {
    super(REFUSALS[code]);
    this.name = "ProfileError";
    this.code = code;
    this.count = count;
  }
}

export const MAX_COMPANY_PROFILES = 50;
const NAME_MAX = 40;
const RESERVED = new Set(["owner", "administrador", "administrator", "membro", "member"]);
const KNOWN: ReadonlySet<string> = new Set(PERMISSIONS);

interface Row {
  id: string;
  kind: ProfileKind;
  name: string;
  requires_code: number;
  updated_at: number;
}

function hydrate(db: DatabaseSync, row: Row): Profile {
  const held = new Set<Permission>();
  if (row.kind === "owner") for (const permission of PERMISSIONS) held.add(permission);
  else {
    for (const r of db.prepare("SELECT permission FROM profile_permissions WHERE profile_id = ?").all(row.id)) {
      if (KNOWN.has(String(r.permission))) held.add(r.permission as Permission);
    }
  }
  const administrative = [...held].some(isAdministrative);
  return { id: row.id, kind: row.kind, name: row.name, requiresCode: row.kind === "owner" || row.requires_code === 1 || administrative, permissions: held, updatedAt: row.updated_at };
}

const SELECT = "SELECT id, kind, name, requires_code, updated_at FROM profiles";

export function getProfile(db: DatabaseSync, id: string): Profile | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as unknown as Row | undefined;
  return row ? hydrate(db, row) : null;
}

/** Factory profiles first (Owner, Administrator, Member), then the company's by name. */
export function listProfiles(db: DatabaseSync): (Profile & { people: number })[] {
  const rows = db.prepare(`${SELECT} ORDER BY CASE kind WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, lower(name)`).all() as unknown as Row[];
  const counts = new Map(db.prepare("SELECT profile_id AS id, count(*) AS n FROM people GROUP BY profile_id").all().map((r) => [String(r.id), Number(r.n)]));
  return rows.map((row) => ({ ...hydrate(db, row), people: counts.get(row.id) ?? 0 }));
}

function cleanName(db: DatabaseSync, raw: string, exceptId?: string): string {
  const name = raw.trim().normalize("NFC");
  if (name.length < 1 || name.length > NAME_MAX || RESERVED.has(name.toLowerCase())) throw new ProfileError("name");
  const taken = db.prepare("SELECT id FROM profiles WHERE lower(name) = lower(?)").get(name) as { id: string } | undefined;
  if (taken && taken.id !== exceptId) throw new ProfileError("name");
  return name;
}

const unique = (permissions: readonly Permission[]): Permission[] => [...new Set(permissions)];
const holdsAdministrative = (permissions: Iterable<Permission>): boolean => [...permissions].some(isAdministrative);

function checkGrant(db: DatabaseSync, actor: string, permissions: readonly Permission[]): void {
  const by = authorityOf(db, actor);
  if (by.unlimited) return;
  if (!permissions.every((permission) => by.permissions.has(permission))) throw new ProfileError("grant");
}

export function createProfile(db: DatabaseSync, actor: string, input: ProfileInput, now: number = Date.now(), ipPrefix?: string): Profile {
  return withTransaction(db, () => {
    const company = Number(db.prepare("SELECT count(*) AS n FROM profiles WHERE kind = 'custom'").get()!.n);
    if (company >= MAX_COMPANY_PROFILES) throw new ProfileError("too-many");
    const name = cleanName(db, input.name);
    const permissions = unique(input.permissions);
    checkGrant(db, actor, permissions);
    const id = randomUUID();
    db.prepare("INSERT INTO profiles (id, kind, name, requires_code, created_at, updated_at) VALUES (?, 'custom', ?, ?, ?, ?)")
      .run(id, name, input.requiresCode || holdsAdministrative(permissions) ? 1 : 0, now, now);
    const grant = db.prepare("INSERT OR IGNORE INTO profile_permissions (profile_id, permission) VALUES (?, ?)");
    for (const permission of permissions) grant.run(id, permission);
    appendAudit(db, { actor, event: "profile.created", target: id, ipPrefix, details: { name, permissions: permissions.length } }, now);
    return getProfile(db, id)!;
  });
}

/** Saves the profile as the editor shows it. Permissions this version does not know stay in the database. */
export function changeProfile(
  db: DatabaseSync,
  actor: string,
  id: string,
  input: ProfileInput & { updatedAt: number },
  now: number = Date.now(),
  ipPrefix?: string,
): Profile {
  return keepingAManager(db, () => {
    const before = getProfile(db, id);
    if (!before) throw new ProfileError("missing");
    if (before.kind === "owner") throw new ProfileError("fixed");
    if (before.updatedAt !== input.updatedAt) throw new ProfileError("changed");
    const permissions = unique(input.permissions);
    if (!mayEdit(authorityOf(db, actor), before, permissions)) throw new ProfileError("grant");
    // A factory profile keeps its (empty) name, which the screen translates.
    const name = before.kind === "custom" ? cleanName(db, input.name, id) : before.name;
    const requiresCode = input.requiresCode || holdsAdministrative(permissions);
    db.prepare("UPDATE profiles SET name = ?, requires_code = ?, updated_at = ? WHERE id = ?").run(name, requiresCode ? 1 : 0, now, id);
    db.prepare(`DELETE FROM profile_permissions WHERE profile_id = ? AND permission IN (${PERMISSIONS.map(() => "?").join(", ")})`).run(id, ...PERMISSIONS);
    const grant = db.prepare("INSERT OR IGNORE INTO profile_permissions (profile_id, permission) VALUES (?, ?)");
    for (const permission of permissions) grant.run(id, permission);
    const added = permissions.filter((p) => !before.permissions.has(p));
    const removed = [...before.permissions].filter((p) => !permissions.includes(p));
    const gainedAdministrative = !holdsAdministrative(before.permissions) && holdsAdministrative(permissions);
    if ((!before.requiresCode && requiresCode) || gainedAdministrative) {
      // Whoever must now give a code loses the sessions opened without one. "Never ask" only exempts people while the
      // profile has no administrative permission.
      db.prepare(`UPDATE sessions SET ended_at = ?, end_reason = 'session_revoked'
        WHERE ended_at IS NULL AND verified = 0 AND person_id IN (SELECT id FROM people WHERE profile_id = ? ${gainedAdministrative ? "" : "AND mfa_exception <> 'never'"})`).run(now, id);
    }
    appendAudit(db, {
      actor, event: "profile.changed", target: id, ipPrefix,
      // A factory profile's name is empty here too: whoever reads the line translates it by the target.
      details: { name, ...(name !== before.name ? { previousName: before.name } : {}), added: added.join(","), removed: removed.join(","), requiresCode },
    }, now);
    return getProfile(db, id)!;
  });
}

export function deleteProfile(db: DatabaseSync, actor: string, id: string, now: number = Date.now(), ipPrefix?: string): void {
  withTransaction(db, () => {
    const profile = getProfile(db, id);
    if (!profile) throw new ProfileError("missing");
    if (profile.kind !== "custom") throw new ProfileError("fixed");
    if (!mayEdit(authorityOf(db, actor), profile, [])) throw new ProfileError("grant");
    const people = Number(db.prepare("SELECT count(*) AS n FROM people WHERE profile_id = ?").get(id)!.n);
    if (people > 0) throw new ProfileError("in-use", people);
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = ?").run(id);
    db.prepare("DELETE FROM profiles WHERE id = ?").run(id);
    appendAudit(db, { actor, event: "profile.deleted", target: id, ipPrefix, details: { name: profile.name } }, now);
  });
}
