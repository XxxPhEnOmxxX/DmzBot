// How often server mode lets a password, code or link be tried, per account and per origin, over identity.db.
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIPv4, isIPv6 } from "node:net";
import type { DatabaseSync } from "node:sqlite";

import { ipcPeer } from "../request-auth.ts";
import { withTransaction } from "./db.ts";

const WINDOW_MS = 15 * 60_000;
const BLOCK_MS = 15 * 60_000;
/** From this failure in a row, an account waits before the next try, twice as long each time. */
const WAIT_FROM = 3;
const ACCOUNT_LIMIT = 10;
const ORIGIN_LIMIT = 30;

export interface ThrottleSubject {
  /** The e-mail typed, whether or not an account has it, so both answer alike. */
  account?: string;
  /** From `clientAddress`. */
  origin: string;
}

export type ThrottleAnswer = { allowed: true } | { allowed: false; retryAfterMs: number };

interface Counter {
  failures: number;
  windowStartedAt: number;
  lastFailureAt: number;
  blockedUntil: number | null;
}

/** A hash, because people type passwords into the e-mail field. */
const accountKey = (account: string) => `account:${createHash("sha256").update(account.trim().normalize("NFC").toLowerCase()).digest("base64url")}`;
const originKey = (origin: string) => `origin:${origin}`;

/** The counter as it stands now: a finished block or an old window counts for nothing. */
function counter(db: DatabaseSync, key: string, now: number): Counter | null {
  const row = db.prepare("SELECT failures, window_started_at, last_failure_at, blocked_until FROM throttles WHERE key = ?").get(key);
  if (!row) return null;
  const found: Counter = {
    failures: Number(row.failures),
    windowStartedAt: Number(row.window_started_at),
    lastFailureAt: Number(row.last_failure_at),
    blockedUntil: row.blocked_until === null ? null : Number(row.blocked_until),
  };
  const live = found.blockedUntil === null ? now - found.windowStartedAt < WINDOW_MS : now < found.blockedUntil;
  return live ? found : null;
}

/** Ask before looking at what was typed; a refused try is not counted. */
export function checkThrottle(db: DatabaseSync, subject: ThrottleSubject, now: number = Date.now()): ThrottleAnswer {
  let until = counter(db, originKey(subject.origin), now)?.blockedUntil ?? 0;
  const account = subject.account === undefined ? null : counter(db, accountKey(subject.account), now);
  if (account) {
    const wait = account.failures < WAIT_FROM ? 0 : account.lastFailureAt + 1000 * 2 ** (account.failures - WAIT_FROM);
    until = Math.max(until, account.blockedUntil ?? wait);
  }
  return until > now ? { allowed: false, retryAfterMs: until - now } : { allowed: true };
}

/** True when this failure is the one that reached the limit. */
function count(db: DatabaseSync, key: string, limit: number, now: number): boolean {
  const current = counter(db, key, now);
  if (current && current.blockedUntil !== null) return false;
  const failures = (current?.failures ?? 0) + 1;
  const reached = failures >= limit;
  db.prepare(`
    INSERT INTO throttles (key, failures, window_started_at, last_failure_at, blocked_until) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, window_started_at = excluded.window_started_at,
      last_failure_at = excluded.last_failure_at, blocked_until = excluded.blocked_until
  `).run(key, failures, current?.windowStartedAt ?? now, now, reached ? now + BLOCK_MS : null);
  return reached;
}

/** `accountLocked` is true once, on the failure that locked the account: the moment to send the unlock link. */
export function recordFailure(db: DatabaseSync, subject: ThrottleSubject, now: number = Date.now()): { accountLocked: boolean } {
  return withTransaction(db, () => {
    // Anyone can make a new counter by typing a new e-mail, so the spent ones go.
    db.prepare("DELETE FROM throttles WHERE window_started_at <= ? AND (blocked_until IS NULL OR blocked_until <= ?)")
      .run(now - WINDOW_MS, now);
    count(db, originKey(subject.origin), ORIGIN_LIMIT, now);
    const accountLocked = subject.account === undefined ? false : count(db, accountKey(subject.account), ACCOUNT_LIMIT, now);
    return { accountLocked };
  });
}

/** Clears the account's failures. The origin keeps its own: one good password must not reset a guessing run. */
export function recordSuccess(db: DatabaseSync, subject: ThrottleSubject): void {
  if (subject.account !== undefined) db.prepare("DELETE FROM throttles WHERE key = ?").run(accountKey(subject.account));
}

/** The /64 an IPv6 address is in, since one machine holds a whole /64; anything else as it is. */
function originOf(address: string): string {
  const bare = address.trim().toLowerCase().replace(/%.*$/, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(bare)?.[1];
  if (mapped && isIPv4(mapped)) return mapped;
  if (isIPv4(bare)) return bare;
  if (!isIPv6(bare)) return "unknown";
  const [head = "", tail] = bare.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(":") : [];
    // A dotted IPv4 ending fills two groups.
    const width = after.length + (after.at(-1)?.includes(".") ? 1 : 0);
    groups.push(...Array<string>(8 - groups.length - width).fill("0"), ...after);
  }
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/** Who is trying. X-Forwarded-For is believed only on the proxy's socket (DMZ_TUNNEL_SOCKET), where only the proxy
 * connects and its hop is the last one; anywhere else the client writes that header itself. */
export function clientAddress(req: IncomingMessage, { proxySocket }: { proxySocket: boolean }): string {
  if (proxySocket && ipcPeer(req)) {
    const header = req.headers["x-forwarded-for"];
    const hops = (Array.isArray(header) ? header.join(",") : header ?? "").split(",");
    return originOf(hops.at(-1) ?? "");
  }
  return originOf(req.socket?.remoteAddress ?? "");
}
