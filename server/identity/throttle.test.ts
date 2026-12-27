import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openIdentityDb } from "./db.ts";
import { checkThrottle, clientAddress, recordFailure, recordSuccess } from "./throttle.ts";

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 12, 12, 0, 0);
const who = { account: "maria@empresa.com", origin: "203.0.113.7" };

let dir: string;
let db: DatabaseSync;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-throttle-"));
  db = openIdentityDb(dir);
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Fails `count` times, each one after whatever wait the last one asked for. */
function failInARow(count: number, subject: { account?: string; origin: string } = who, from = START) {
  let now = from;
  let last = { accountLocked: false };
  for (let i = 0; i < count; i++) {
    const answer = checkThrottle(db, subject, now);
    if (!answer.allowed) now += answer.retryAfterMs;
    last = recordFailure(db, subject, now);
  }
  return { now, last };
}

describe("throttle by account", () => {
  it("lets the first two failures through and doubles the wait from the third", () => {
    let now = START;
    for (let i = 0; i < 2; i++) recordFailure(db, who, now);
    expect(checkThrottle(db, who, now)).toEqual({ allowed: true });
    for (const seconds of [1, 2, 4]) {
      recordFailure(db, who, now);
      expect(checkThrottle(db, who, now)).toEqual({ allowed: false, retryAfterMs: seconds * 1000 });
      expect(checkThrottle(db, who, now + seconds * 1000 - 1)).toEqual({ allowed: false, retryAfterMs: 1 });
      now += seconds * 1000;
      expect(checkThrottle(db, who, now)).toEqual({ allowed: true });
    }
  });

  it("locks the account for 15 minutes on the 10th failure, and says so once", () => {
    const { now: ninth, last } = failInARow(9);
    expect(last.accountLocked).toBe(false);
    const now = ninth + 64_000;
    expect(recordFailure(db, who, now)).toEqual({ accountLocked: true });
    expect(recordFailure(db, who, now + 1000)).toEqual({ accountLocked: false });
    expect(checkThrottle(db, who, now)).toEqual({ allowed: false, retryAfterMs: 15 * MINUTE });
    // Another origin does not get around an account lock.
    expect(checkThrottle(db, { ...who, origin: "198.51.100.1" }, now + 15 * MINUTE - 1)).toEqual({ allowed: false, retryAfterMs: 1 });
    expect(checkThrottle(db, who, now + 15 * MINUTE)).toEqual({ allowed: true });
    expect(recordFailure(db, who, now + 15 * MINUTE)).toEqual({ accountLocked: false });
  });

  it("counts failures within 15 minutes only", () => {
    failInARow(9);
    const later = START + 15 * MINUTE;
    expect(recordFailure(db, who, later)).toEqual({ accountLocked: false });
    expect(checkThrottle(db, who, later)).toEqual({ allowed: true });
  });

  it("forgets the account's failures on success, but not the origin's", () => {
    failInARow(9);
    recordSuccess(db, who);
    expect(checkThrottle(db, who, START)).toEqual({ allowed: true });
    for (let i = 0; i < 21; i++) recordFailure(db, { origin: who.origin }, START);
    expect(checkThrottle(db, who, START)).toEqual({ allowed: false, retryAfterMs: 15 * MINUTE });
  });

  it("keeps no address in the database", () => {
    failInARow(3);
    const keys = db.prepare("SELECT key FROM throttles").all().map((row) => String(row.key));
    expect(keys.join(" ")).not.toContain("maria");
  });
});

describe("throttle by origin", () => {
  it("blocks an origin for 15 minutes on its 30th failure across accounts", () => {
    for (let i = 0; i < 29; i++) recordFailure(db, { account: `p${i}@empresa.com`, origin: who.origin }, START);
    const other = { account: "new@empresa.com", origin: who.origin };
    expect(checkThrottle(db, other, START)).toEqual({ allowed: true });
    recordFailure(db, other, START);
    expect(checkThrottle(db, { origin: who.origin }, START)).toEqual({ allowed: false, retryAfterMs: 15 * MINUTE });
    expect(checkThrottle(db, { ...other, origin: "198.51.100.1" }, START)).toEqual({ allowed: true });
    expect(checkThrottle(db, { origin: who.origin }, START + 15 * MINUTE)).toEqual({ allowed: true });
  });

  it("drops counters nothing depends on any more", () => {
    for (let i = 0; i < 5; i++) recordFailure(db, { account: `p${i}@empresa.com`, origin: `203.0.113.${i}` }, START);
    recordFailure(db, who, START + 16 * MINUTE);
    expect(db.prepare("SELECT count(*) AS n FROM throttles").get()!.n).toBe(2);
  });
});

describe("clientAddress", () => {
  const request = (remoteAddress: string | undefined, forwarded?: string) => ({
    socket: { remoteAddress, remoteFamily: remoteAddress === undefined ? undefined : "IPv4" },
    headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded },
  }) as unknown as IncomingMessage;

  it("reads the last X-Forwarded-For hop on the proxy socket only", () => {
    const viaSocket = request(undefined, "198.51.100.9, 203.0.113.7");
    expect(clientAddress(viaSocket, { proxySocket: true })).toBe("203.0.113.7");
    expect(clientAddress(viaSocket, { proxySocket: false })).toBe("unknown");
    expect(clientAddress(request("10.0.0.5", "203.0.113.7"), { proxySocket: true })).toBe("10.0.0.5");
    expect(clientAddress(request("127.0.0.1", "203.0.113.7"), { proxySocket: true })).toBe("127.0.0.1");
  });

  it("never returns what is not an address", () => {
    expect(clientAddress(request(undefined, "evil\nline"), { proxySocket: true })).toBe("unknown");
    expect(clientAddress(request(undefined), { proxySocket: true })).toBe("unknown");
  });

  it.each([
    ["2001:db8:85a3:12:8a2e:370:7334:1", "2001:db8:85a3:12::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["2001:0DB8:85A3:0012::9", "2001:db8:85a3:12::/64"],
    ["fe80::1%eth0", "fe80:0:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
  ])("groups the IPv6 address %s as %s", (address, origin) => {
    expect(clientAddress(request(address), { proxySocket: false })).toBe(origin);
  });
});

// Proof of 2026-12-27-32, item 10b. Decided by the identity spec (Q25): off the proxy socket the origin is the socket's
// address, so every person behind a TCP proxy on this machine shares one origin count.
describe("behind a TCP proxy on loopback", () => {
  it("counts every person's failures against the proxy's own address", () => {
    const through = (forwarded: string) => clientAddress(
      { socket: { remoteAddress: "127.0.0.1", remoteFamily: "IPv4" }, headers: { "x-forwarded-for": forwarded } } as unknown as IncomingMessage,
      { proxySocket: false },
    );
    for (let i = 0; i < 30; i++) recordFailure(db, { account: `p${i}@empresa.com`, origin: through(`203.0.113.${i}`) }, START);
    expect(checkThrottle(db, { account: "maria@empresa.com", origin: through("198.51.100.1") }, START + 1).allowed).toBe(false);
  });
});
