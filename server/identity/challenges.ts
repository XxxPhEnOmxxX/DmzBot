// The 6-digit codes of server mode: each bound to a challenge of 10 minutes, which is not yet a session, and to the
// browser that opened it.
import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { ChallengePurpose } from "../../shared/identity/types.ts";
import { withTransaction } from "./db.ts";

export const CHALLENGE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
/** The first message and three more. */
const MAX_SENDS = 4;
const RESEND_WAIT_MS = 60_000;

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
const hashOf = (id: string, code: string) => createHash("sha256").update(`${id}:${code}`).digest("hex");

export function createChallenge(
  db: DatabaseSync,
  input: { personId: string; purpose: ChallengePurpose; deviceHash: string; sessionId?: string },
  now: number = Date.now(),
): { id: string; code: string; expiresAt: number } {
  const id = randomUUID();
  const code = newCode();
  const expiresAt = now + CHALLENGE_TTL_MS;
  withTransaction(db, () => {
    db.prepare("DELETE FROM challenges WHERE person_id = ? AND (expires_at <= ? OR (purpose = ? AND device_hash = ? AND used_at IS NULL))")
      .run(input.personId, now, input.purpose, input.deviceHash);
    db.prepare("INSERT INTO challenges (id, person_id, purpose, code_hash, sent_at, created_at, expires_at, device_hash, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, input.personId, input.purpose, hashOf(id, code), now, now, expiresAt, input.deviceHash, input.sessionId ?? null);
  });
  return { id, code, expiresAt };
}

export type ResendAnswer =
  /** `undo` puts back the code this one replaces, for a message that could not be sent. */
  | { status: "sent"; code: string; personId: string; expiresAt: number; undo: () => void }
  | { status: "wait"; retryAfterMs: number }
  | { status: "limit" | "gone" };

/** A new code for the same challenge. It gives no tries back and no more time. */
export function resendChallenge(db: DatabaseSync, id: string, deviceHash: string, now: number = Date.now()): ResendAnswer {
  return withTransaction(db, (): ResendAnswer => {
    const row = db.prepare("SELECT person_id, code_hash, sends, sent_at, expires_at FROM challenges WHERE id = ? AND device_hash = ? AND used_at IS NULL AND expires_at > ? AND attempts < ?")
      .get(id, deviceHash, now, MAX_ATTEMPTS);
    if (!row) return { status: "gone" };
    if (Number(row.sends) >= MAX_SENDS) return { status: "limit" };
    const wait = Number(row.sent_at) + RESEND_WAIT_MS - now;
    if (wait > 0) return { status: "wait", retryAfterMs: wait };
    const code = newCode();
    db.prepare("UPDATE challenges SET code_hash = ?, sends = sends + 1, sent_at = ? WHERE id = ?").run(hashOf(id, code), now, id);
    const undo = () => void db.prepare("UPDATE challenges SET code_hash = ? WHERE id = ? AND code_hash = ?").run(String(row.code_hash), id, hashOf(id, code));
    return { status: "sent", code, personId: String(row.person_id), expiresAt: Number(row.expires_at), undo };
  });
}

export type CodeAnswer =
  | { status: "ok"; personId: string; sessionId: string | null }
  | { status: "wrong"; personId: string }
  | { status: "gone" };

/** The try is counted before the code is looked at, so tries in parallel cannot pass five. */
export function verifyChallenge(
  db: DatabaseSync,
  input: { id: string; code: string; deviceHash: string; purpose: ChallengePurpose },
  now: number = Date.now(),
): CodeAnswer {
  return withTransaction(db, (): CodeAnswer => {
    const row = db.prepare(`UPDATE challenges SET attempts = attempts + 1
      WHERE id = ? AND purpose = ? AND device_hash = ? AND used_at IS NULL AND expires_at > ? AND attempts < ?
      RETURNING person_id, code_hash, session_id`).get(input.id, input.purpose, input.deviceHash, now, MAX_ATTEMPTS);
    if (!row) return { status: "gone" };
    const personId = String(row.person_id);
    if (!timingSafeEqual(Buffer.from(String(row.code_hash)), Buffer.from(hashOf(input.id, input.code)))) return { status: "wrong", personId };
    db.prepare("UPDATE challenges SET used_at = ? WHERE id = ?").run(now, input.id);
    return { status: "ok", personId, sessionId: row.session_id === null ? null : String(row.session_id) };
  });
}
