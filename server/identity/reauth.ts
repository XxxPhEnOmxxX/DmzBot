// Asking who is at the keyboard again before an action that changes who can get in (Q61): the password, and the code
// where the person has one, open 10 minutes in that session only. After a password recovery those actions stay shut for
// 24 hours in every session of the person, but for changing their own password (Q58).
import type { DatabaseSync } from "node:sqlite";

import { blockedAfterRecovery, type SensitiveAction } from "../../shared/identity/sensitive-actions.ts";
import { createAttempts, inTurn, UNSENT, type Busy, type Client, type IdentityContext, type Throttled, type Unsent } from "./attempts.ts";
import { createChallenge, verifyChallenge } from "./challenges.ts";
import { withTransaction } from "./db.ts";
import { deviceHash } from "./devices.ts";
import { maskEmail } from "./mail.ts";
import { mfaRequirement } from "./mfa-policy.ts";
import { PasswordQueueFull, unmatchableHash, verifyPassword } from "./password.ts";
import { getPerson, type Person } from "./people.ts";
import { checkThrottle, recordSuccess } from "./throttle.ts";

export const REAUTH_WINDOW_MS = 10 * 60_000;
const RECOVERY_BLOCK_MS = 24 * 3_600_000;

export type Sensitive =
  | { status: "ok"; personId: string }
  | { status: "reauth_required" | "forbidden" }
  | { status: "blocked"; until: number };

const liveSession = (db: DatabaseSync, id: string, now: number) =>
  db.prepare(`SELECT s.reauth_at AS reauthAt, p.id AS personId, p.sensitive_blocked_until AS blockedUntil
    FROM sessions s JOIN people p ON p.id = s.person_id
    WHERE s.id = ? AND s.ended_at IS NULL AND s.expires_at > ? AND p.state = 'active'`).get(id, now);

/** Ask before every sensitive action. Only a live session passes: a script token is not one. */
export function requireSensitive(db: DatabaseSync, sessionId: string, action: SensitiveAction, now: number = Date.now()): Sensitive {
  const session = liveSession(db, sessionId, now);
  if (!session) return { status: "forbidden" };
  const until = Number(session.blockedUntil ?? 0);
  if (until > now && blockedAfterRecovery(action)) return { status: "blocked", until };
  if (session.reauthAt === null || now - Number(session.reauthAt) >= REAUTH_WINDOW_MS) return { status: "reauth_required" };
  return { status: "ok", personId: String(session.personId) };
}

/** Starts the 24 h; for a completed password recovery. */
export function blockSensitive(db: DatabaseSync, personId: string, now: number = Date.now()): void {
  db.prepare("UPDATE people SET sensitive_blocked_until = ? WHERE id = ?").run(now + RECOVERY_BLOCK_MS, personId);
}

type Done = { status: "done"; reauthUntil: number };
export type ReauthResult = Done | Throttled | Busy | Unsent | { status: "code"; challengeId: string; email: string } | { status: "refused" };
export type ReauthCodeResult = Done | Throttled | { status: "refused" | "expired" };

export function createReauth(context: IdentityContext) {
  const { db, now, sendCode, originThrottle, audit, failed } = createAttempts(context);
  const dummy = unmatchableHash();
  const personOf = (sessionId: string): Person | null => {
    const session = liveSession(db, sessionId, now());
    return session ? getPerson(db, String(session.personId)) : null;
  };

  const open = (sessionId: string, person: Person, client: Client): Done => {
    const at = now();
    withTransaction(db, () => {
      recordSuccess(db, { account: person.email, origin: client.origin });
      db.prepare("UPDATE sessions SET reauth_at = ? WHERE id = ?").run(at, sessionId);
      audit("reauth.done", person.id, client, person.id);
    });
    return { status: "done", reauthUntil: at + REAUTH_WINDOW_MS };
  };

  async function check(sessionId: string, person: Person, typed: string, client: Client): Promise<ReauthResult> {
    const allowed = checkThrottle(db, { account: person.email, origin: client.origin }, now()).allowed;
    const stored = db.prepare("SELECT hash FROM passwords WHERE person_id = ?").get(person.id)?.hash as string | undefined;
    let matches: boolean;
    try {
      matches = await verifyPassword(typed, stored ?? dummy);
    } catch (error) {
      if (error instanceof PasswordQueueFull) return { status: "busy", retryAfterSeconds: error.retryAfterSeconds };
      throw error;
    }
    if (!allowed) return { status: "refused" };
    // Read again: the session or the person may have changed while the password was being checked.
    const current = personOf(sessionId);
    if (!current) return { status: "refused" };
    if (!matches || !stored) {
      failed("reauth.refused", current.email, current, client)();
      return { status: "refused" };
    }
    if (!mfaRequirement(db, current).required) return open(sessionId, current, client);
    // The code is bound to the session that asked for it, not to the browser.
    const challenge = createChallenge(db, { personId: current.id, purpose: "reauth", deviceHash: deviceHash(sessionId), sessionId }, now());
    if (!await sendCode(current, challenge.code, challenge.expiresAt)) {
      withTransaction(db, () => {
        db.prepare("DELETE FROM challenges WHERE id = ?").run(challenge.id);
        audit("code.failed", current.id, client);
      });
      return UNSENT;
    }
    withTransaction(db, () => audit("code.sent", current.id, client));
    return { status: "code", challengeId: challenge.id, email: maskEmail(current.email) };
  }

  return {
    async password(sessionId: string, password: string, client: Client): Promise<ReauthResult> {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = personOf(sessionId);
      if (!person) return { status: "refused" };
      return await inTurn(person.email, () => check(sessionId, person, password, client)) ?? { status: "refused" };
    },

    code(sessionId: string, input: { challengeId: string; code: string }, client: Client): ReauthCodeResult {
      const blocked = originThrottle(client);
      if (blocked) return blocked;
      const person = personOf(sessionId);
      const asked = db.prepare("SELECT 1 FROM challenges WHERE id = ? AND session_id = ? AND purpose = 'reauth'").get(input.challengeId, sessionId);
      if (!person || !asked) return { status: "expired" };
      if (!checkThrottle(db, { account: person.email, origin: client.origin }, now()).allowed) return { status: "refused" };
      const { answer, after } = withTransaction(db, () => {
        const answer = verifyChallenge(db, { id: input.challengeId, code: input.code, deviceHash: deviceHash(sessionId), purpose: "reauth" }, now());
        if (answer.status === "ok") audit("code.accepted", person.id, client);
        return { answer, after: answer.status === "wrong" ? failed("code.refused", person.email, person, client) : undefined };
      });
      after?.();
      if (answer.status === "gone") return { status: "expired" };
      return answer.status === "wrong" ? { status: "refused" } : open(sessionId, person, client);
    },
  };
}
