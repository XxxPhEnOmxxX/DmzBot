// What a signed-in person reads about their own account, and the devices they are signed in on.
import { effectivePermissions } from "../../shared/identity/permissions.ts";
import type { DeviceInfo, MeResponse } from "../../shared/identity/types.ts";
import { createAttempts, type Client, type IdentityContext } from "./attempts.ts";
import { appendAudit } from "./audit.ts";
import { withTransaction } from "./db.ts";
import { ipPrefix } from "./devices.ts";
import { mfaRequirement } from "./mfa-policy.ts";
import { getPerson, setLanguage } from "./people.ts";
import { getProfile } from "./profiles.ts";
import { REAUTH_WINDOW_MS } from "./reauth.ts";

export function createAccount(context: IdentityContext) {
  const { db, now, serverName, audit } = createAttempts(context);
  const deviceOf = (sessionId: string) => db.prepare("SELECT device_id AS device FROM sessions WHERE id = ?").get(sessionId)?.device as string | null | undefined;

  return {
    me(personId: string, sessionId: string): MeResponse {
      const person = getPerson(db, personId)!;
      const session = db.prepare(`SELECT s.expires_at AS expiresAt, s.max_expires_at AS maxExpiresAt, s.reauth_at AS reauthAt,
        p.must_change_password AS mustChange, p.sensitive_blocked_until AS blockedUntil
        FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.id = ?`).get(sessionId)!;
      const until = session.reauthAt === null ? 0 : Number(session.reauthAt) + REAUTH_WINDOW_MS;
      const blocked = Number(session.blockedUntil ?? 0);
      const profile = person.profileId ? getProfile(db, person.profileId) : null;
      const changed = db.prepare("SELECT changed_at AS at FROM passwords WHERE person_id = ?").get(personId)?.at;
      return {
        person: { id: person.id, email: person.email, name: person.name, profile: { id: profile?.id ?? "", kind: profile?.kind ?? "member", name: profile?.name ?? "" } },
        language: person.language,
        permissions: [...effectivePermissions(profile?.permissions ?? new Set())],
        serverName: serverName(),
        mfa: mfaRequirement(db, person),
        passwordChangedAt: changed === undefined ? null : Number(changed),
        mustChangePassword: session.mustChange === 1,
        session: { expiresAt: Number(session.expiresAt), maxExpiresAt: Number(session.maxExpiresAt), reauthUntil: until > now() ? until : null },
        sensitiveBlockedUntil: blocked > now() ? blocked : null,
      };
    },

    /** The person's own name, by themselves: `personId` is their session's, never one the request named. */
    rename(personId: string, name: string, client: Client): void {
      withTransaction(db, () => {
        const from = getPerson(db, personId)!.name;
        if (from === name) return;
        db.prepare("UPDATE people SET name = ?, updated_at = ? WHERE id = ?").run(name, now(), personId);
        appendAudit(db, { actor: personId, event: "person.renamed", target: personId, ipPrefix: ipPrefix(client.origin) ?? undefined, details: { from, to: name } }, now());
      });
    },

    /** The person's own language, by themselves, as `rename`. */
    chooseLanguage(personId: string, language: string): void {
      setLanguage(db, personId, language);
    },

    /** The devices with a session still open. */
    devices(personId: string, sessionId: string): DeviceInfo[] {
      const current = deviceOf(sessionId);
      return db.prepare(`SELECT d.id, d.label, d.platform, d.ip_prefix AS ipPrefix, d.last_seen_at AS lastSeenAt FROM devices d
        WHERE d.person_id = ? AND EXISTS (SELECT 1 FROM sessions s WHERE s.device_id = d.id AND s.ended_at IS NULL AND s.expires_at > ?)
        ORDER BY d.last_seen_at DESC, d.rowid`).all(personId, now())
        .map((row) => ({ ...(row as unknown as Omit<DeviceInfo, "current">), current: row.id === current }));
    },

    /** False when the device is not this person's or has no session open. */
    endDevice(personId: string, deviceId: string, client: Client): boolean {
      return withTransaction(db, () => {
        const ended = db.prepare("UPDATE sessions SET ended_at = ?, end_reason = 'session_revoked' WHERE person_id = ? AND device_id = ? AND ended_at IS NULL")
          .run(now(), personId, deviceId).changes > 0;
        if (ended) audit("sessions.ended", personId, client, personId);
        return ended;
      });
    },

    signOutOthers(personId: string, sessionId: string, client: Client): number {
      return withTransaction(db, () => {
        const ended = Number(db.prepare("UPDATE sessions SET ended_at = ?, end_reason = 'session_revoked' WHERE person_id = ? AND id != ? AND ended_at IS NULL")
          .run(now(), personId, sessionId).changes);
        audit("sessions.ended", personId, client, personId);
        return ended;
      });
    },

    signOut(personId: string, sessionId: string, client: Client): void {
      withTransaction(db, () => {
        db.prepare("UPDATE sessions SET ended_at = ?, end_reason = 'session_revoked' WHERE id = ? AND ended_at IS NULL").run(now(), sessionId);
        audit("session.ended", personId, client, personId);
      });
    },
  };
}
