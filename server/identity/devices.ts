// The browsers a person signed in from. The __Host-dmz_device cookie groups their sessions and decides the new-device
// alert; it never stands in for a code.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { labelFromUserAgent } from "../request-auth.ts";
import { withTransaction } from "./db.ts";

export const DEVICE_COOKIE_MAX_AGE_SECONDS = 400 * 86_400;
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

/** The token the browser already has, or a new one. */
export const deviceToken = (presented: string | undefined): string =>
  presented && TOKEN.test(presented) ? presented : randomBytes(32).toString("base64url");
export const deviceHash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** Where an address roughly is: the /24 of IPv4; IPv6 already comes as its /64. */
export function ipPrefix(origin: string): string | null {
  if (origin === "unknown") return null;
  return origin.includes("/") ? origin : origin.replace(/\.\d+$/, ".0/24");
}

const PLATFORMS: Array<[RegExp, string]> = [
  [/android/i, "Android"], [/iphone|ipad/i, "iOS"], [/windows/i, "Windows"], [/mac os|macintosh/i, "macOS"], [/linux/i, "Linux"],
];

export interface Device {
  id: string;
  isNew: boolean;
  label: string;
  platform: string;
  ipPrefix: string | null;
}

export function rememberDevice(
  db: DatabaseSync,
  input: { personId: string; token: string; userAgent: string | undefined; origin: string },
  now: number = Date.now(),
): Device {
  const hash = deviceHash(input.token);
  const seen = {
    label: labelFromUserAgent(input.userAgent).slice(0, 80),
    platform: PLATFORMS.find(([pattern]) => pattern.test(input.userAgent ?? ""))?.[1] ?? "",
    ipPrefix: ipPrefix(input.origin),
  };
  return withTransaction(db, () => {
    const row = db.prepare("SELECT id FROM devices WHERE person_id = ? AND cookie_hash = ?").get(input.personId, hash);
    if (row) {
      db.prepare("UPDATE devices SET label = ?, platform = ?, ip_prefix = ?, last_seen_at = ? WHERE id = ?")
        .run(seen.label, seen.platform, seen.ipPrefix, now, String(row.id));
      return { id: String(row.id), isNew: false, ...seen };
    }
    const id = randomUUID();
    db.prepare("INSERT INTO devices (id, person_id, cookie_hash, label, platform, ip_prefix, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, input.personId, hash, seen.label, seen.platform, seen.ipPrefix, now, now);
    return { id, isNew: true, ...seen };
  });
}
