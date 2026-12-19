// The sessions of server mode, kept in identity.db. Only the sha256 of a token is stored, and what a session may do
// comes from the person's profile at each request, not from the day it opened.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { effectivePermissions, scopesForPermissions, type Permission } from "../../shared/identity/permissions.ts";
import type { SessionEndCode, SessionEndReason } from "../../shared/session-end.ts";
import type { IdentityGate } from "../request-auth.ts";
import type { SessionRecord } from "./session-record.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { parseTokenPermissions } from "./script-tokens.ts";
import { getProfile, type ProfileKind } from "./profiles.ts";

const DAY = 86_400_000;
/** Verified: 14 days unused, 30 at most. Unverified: 30 days, renewed by use up to 180. */
const TERMS = { verified: { idle: 14 * DAY, max: 30 * DAY }, unverified: { idle: 30 * DAY, max: 180 * DAY } };
/** A busy session writes its last use once a minute. */
const RENEW_EVERY_MS = 60_000;

const TICKET_TTL_MS = 60_000;
const TICKETS_PER_SESSION = 5;

/** `admin` only with every administrative permission, as the profile stands now. */
const scopesOf = (db: DatabaseSync, profileId: string | null) => scopesForPermissions(profileId ? getProfile(db, profileId)?.permissions ?? new Set() : new Set());

/** Who is calling and what they may do, as their profile stands at this request. A token holds the intersection of what
 * it carries and what its owner's profile gives now. A person with no profile, or a profile that is gone, holds nothing. */
export interface Principal {
  personId: string;
  profile: { id: string; kind: ProfileKind };
  permissions: ReadonlySet<Permission>;
  credential: "browser" | "token" | "operator";
}

function principalOf(db: DatabaseSync, personId: string, profileId: string | null, credential: Principal["credential"], carried?: readonly Permission[]): Principal {
  const profile = profileId ? getProfile(db, profileId) : null;
  const held = effectivePermissions(profile?.permissions ?? new Set());
  const permissions = carried ? new Set(carried.filter((permission) => held.has(permission))) : held;
  return { personId, profile: { id: profile?.id ?? "", kind: profile?.kind ?? "member" }, permissions, credential };
}

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export interface NewSession {
  token: string;
  id: string;
  expiresAt: number;
  maxExpiresAt: number;
}

export function createSession(
  db: DatabaseSync,
  input: { person: { id: string; profileId: string | null }; deviceId: string | null; verified: boolean; ipPrefix?: string | null },
  now: number = Date.now(),
): NewSession {
  const token = `dmzs_${randomBytes(32).toString("base64url")}`;
  const id = randomUUID();
  const term = input.verified ? TERMS.verified : TERMS.unverified;
  const session = { token, id, expiresAt: now + term.idle, maxExpiresAt: now + term.max };
  withTransaction(db, () => {
    db.prepare("INSERT INTO sessions (id, person_id, device_id, token_hash, scopes, verified, created_at, last_used_at, expires_at, max_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, input.person.id, input.deviceId, hashOf(token), scopesOf(db, input.person.profileId).join(" "), input.verified ? 1 : 0, now, now, session.expiresAt, session.maxExpiresAt);
    db.prepare("UPDATE people SET last_sign_in_at = ? WHERE id = ?").run(now, input.person.id);
    appendAudit(db, { actor: input.person.id, event: "session.created", target: id, ipPrefix: input.ipPrefix ?? undefined, details: { verified: input.verified } }, now);
  });
  return session;
}

export function endSession(db: DatabaseSync, id: string, reason: SessionEndReason, now: number = Date.now()): boolean {
  return db.prepare("UPDATE sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL").run(now, reason, id).changes > 0;
}

/** Ends every session of the person but `except`; returns how many. */
export function endPersonSessions(db: DatabaseSync, personId: string, reason: SessionEndReason, now: number = Date.now(), except = ""): number {
  return Number(db.prepare("UPDATE sessions SET ended_at = ?, end_reason = ? WHERE person_id = ? AND id != ? AND ended_at IS NULL")
    .run(now, reason, personId, except).changes);
}

export function isSessionLive(db: DatabaseSync, id: string, now: number = Date.now()): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM sessions s JOIN people p ON p.id = s.person_id
    WHERE s.id = ? AND s.ended_at IS NULL AND s.expires_at > ? AND p.state = 'active'`).get(id, now));
}

const PERSON = "p.id AS personId, p.email, p.name, p.profile_id AS profileId, p.state, p.must_change_password AS mustChange";

function record(row: Record<string, unknown>, token: string, scopes: SessionRecord["scopes"]): SessionRecord {
  const email = String(row.email);
  return {
    id: String(row.id),
    tokenHash: hashOf(token),
    label: (String(row.name) || email).slice(0, 80),
    scopes,
    createdAt: Number(row.createdAt),
    lastSeenAt: Number(row.lastSeenAt),
    expiresAt: Number(row.expiresAt),
    userId: String(row.personId),
    identityPerson: true,
    email,
  };
}

/** What the request gate asks in server mode. */
export function createIdentityGate(db: DatabaseSync, now: () => number = Date.now) {
  // One-use and in memory: a stream ticket opens one stream and does not outlive the process.
  const tickets = new Map<string, { sessionId: string; expiresAt: number }>();
  return {
    issueTicket(sessionId: string): { ticket: string; expiresAt: number } {
      for (const [key, entry] of tickets) if (entry.expiresAt <= now()) tickets.delete(key);
      const mine = [...tickets].filter(([, entry]) => entry.sessionId === sessionId);
      for (const [key] of mine.slice(0, Math.max(0, mine.length - TICKETS_PER_SESSION + 1))) tickets.delete(key);
      const ticket = `dmz_tick_${randomBytes(24).toString("base64url")}`;
      const expiresAt = now() + TICKET_TTL_MS;
      tickets.set(hashOf(ticket), { sessionId, expiresAt });
      return { ticket, expiresAt };
    },

    ticket(ticket) {
      const entry = tickets.get(hashOf(ticket));
      tickets.delete(hashOf(ticket));
      if (!entry || entry.expiresAt <= now()) return null;
      const row = db.prepare(`SELECT s.id, s.created_at AS createdAt, s.last_used_at AS lastSeenAt, s.expires_at AS expiresAt, ${PERSON}
        FROM sessions s JOIN people p ON p.id = s.person_id
        WHERE s.id = ? AND s.ended_at IS NULL AND s.expires_at > ? AND p.state = 'active'`).get(entry.sessionId, now());
      return row ? { ...record(row, ticket, scopesOf(db, row.profileId as string | null)), cookieOnly: true, principal: principalOf(db, String(row.personId), row.profileId as string | null, "browser") } : null;
    },

    session(token) {
      const row = db.prepare(`SELECT s.id, s.created_at AS createdAt, s.last_used_at AS lastSeenAt, s.expires_at AS expiresAt, ${PERSON}
        FROM sessions s JOIN people p ON p.id = s.person_id
        WHERE s.token_hash = ? AND s.ended_at IS NULL AND s.expires_at > ? AND p.state = 'active'`).get(hashOf(token), now());
      if (!row) return null;
      // Security: a browser's session is its cookie, never a bearer token.
      return { record: { ...record(row, token, scopesOf(db, row.profileId as string | null)), cookieOnly: true }, mustChangePassword: row.mustChange === 1, principal: principalOf(db, String(row.personId), row.profileId as string | null, "browser") };
    },

    scriptToken(token) {
      const row = db.prepare(`SELECT t.id, t.created_at AS createdAt, coalesce(t.last_used_at, t.created_at) AS lastSeenAt, t.expires_at AS expiresAt, t.permissions AS carried, ${PERSON}
        FROM script_tokens t JOIN people p ON p.id = t.person_id
        WHERE t.token_hash = ? AND t.revoked_at IS NULL AND t.expires_at > ? AND p.state = 'active'`).get(hashOf(token), now());
      if (!row) return null;
      db.prepare("UPDATE script_tokens SET last_used_at = ? WHERE id = ? AND coalesce(last_used_at, 0) <= ?")
        .run(now(), String(row.id), now() - RENEW_EVERY_MS);
      // Security: a script token never holds admin, whatever its owner's profile.
      return { ...record(row, token, ["client"]), token: true, principal: principalOf(db, String(row.personId), row.profileId as string | null, "token", parseTokenPermissions(row.carried)) };
    },

    /** The credential of `dmzbot team apply|export`: live for minutes, renews nothing, and holds what its person holds now. */
    operatorCredential(token) {
      const row = db.prepare(`SELECT o.id, o.created_at AS createdAt, o.created_at AS lastSeenAt, o.expires_at AS expiresAt, ${PERSON}
        FROM operator_credentials o JOIN people p ON p.id = o.person_id
        WHERE o.token_hash = ? AND o.ended_at IS NULL AND o.expires_at > ? AND p.state = 'active'`).get(hashOf(token), now());
      if (!row) return null;
      const profileId = row.profileId as string | null;
      return { ...record(row, token, scopesOf(db, profileId)), principal: principalOf(db, String(row.personId), profileId, "operator") };
    },

    sessionEnd(token): SessionEndCode {
      const hash = hashOf(token);
      const session = db.prepare("SELECT s.end_reason AS reason, p.state FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.token_hash = ?").get(hash);
      if (session) {
        if (session.reason) return session.reason as SessionEndCode;
        return session.state === "active" ? "session_expired" : "session_revoked";
      }
      const script = db.prepare("SELECT revoked_at FROM script_tokens WHERE token_hash = ?").get(hash);
      if (!script) return "session_unknown";
      return script.revoked_at === null ? "session_expired" : "session_revoked";
    },

    renew(sessionId) {
      const at = now();
      db.prepare(`UPDATE sessions SET last_used_at = ?, expires_at = min(? + CASE verified WHEN 1 THEN ? ELSE ? END, max_expires_at)
        WHERE id = ? AND ended_at IS NULL AND expires_at > ? AND last_used_at <= ?`)
        .run(at, at, TERMS.verified.idle, TERMS.unverified.idle, sessionId, at, at - RENEW_EVERY_MS);
    },
  } satisfies IdentityGate & { issueTicket(sessionId: string): { ticket: string; expiresAt: number } };
}
