// The credential of `dmzbot team apply|export --as EMAIL` (ADR 0010, 2026-12-17-42): written straight to identity.db by the
// command, used in memory by the same process, ended when it ends. Only the sha256 is kept; the string never reaches argv,
// the environment, a log, the audit or the output.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { effectivePermissions, type Permission } from "../../shared/identity/permissions.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { findPerson, normalizeEmail } from "./people.ts";
import { getProfile } from "./profiles.ts";

export const OPERATOR_PREFIX = "dmzo_";
export const OPERATOR_TTL_MS = 10 * 60_000;
const DAY = 86_400_000;

export type IssueOperatorResult =
  | { status: "ok"; credential: string; personId: string; email: string }
  | { status: "unknown" | "inactive" }
  | { status: "lacks"; missing: Permission[] };

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** Apaga linhas vencidas ou encerradas há mais de 1 dia. */
export function purgeOperatorCredentials(db: DatabaseSync, now: number = Date.now()): void {
  db.prepare("DELETE FROM operator_credentials WHERE expires_at <= ? OR (ended_at IS NOT NULL AND ended_at <= ?)").run(now - DAY, now - DAY);
}

/** `needs`: what the person must hold now. An unknown person, one not `active` or with no profile gets no credential. */
export function issueOperatorCredential(db: DatabaseSync, input: { email: string; needs: readonly Permission[] }, now: number = Date.now()): IssueOperatorResult {
  const email = normalizeEmail(input.email);
  const person = email ? findPerson(db, email) : null;
  if (!person) return { status: "unknown" };
  const profile = person.state === "active" && person.profileId ? getProfile(db, person.profileId) : null;
  if (!profile) return { status: "inactive" };
  const held = effectivePermissions(profile.permissions);
  const missing = input.needs.filter((permission) => !held.has(permission));
  if (missing.length > 0) return { status: "lacks", missing };
  const credential = `${OPERATOR_PREFIX}${randomBytes(32).toString("base64url")}`;
  withTransaction(db, () => {
    purgeOperatorCredentials(db, now);
    db.prepare("INSERT INTO operator_credentials (id, person_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(randomUUID(), person.id, hashOf(credential), now, now + OPERATOR_TTL_MS);
  });
  return { status: "ok", credential, personId: person.id, email: person.email };
}

/** Ends the credential at the end of the command; idempotent. */
export function endOperatorCredential(db: DatabaseSync, credential: string, now: number = Date.now()): void {
  db.prepare("UPDATE operator_credentials SET ended_at = ? WHERE token_hash = ? AND ended_at IS NULL").run(now, hashOf(credential));
}

/** Security: `details` carries counts only, never content, a key or the credential. */
export function auditTeamEvent(db: DatabaseSync, event: "team.applied" | "team.exported", personId: string, counts: Record<string, number>, now: number = Date.now()): void {
  for (const [key, value] of Object.entries(counts)) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`audit detail ${key} must be a number`);
  }
  withTransaction(db, () => appendAudit(db, { actor: personId, event, details: { ...counts, via: "container" } }, now));
}
