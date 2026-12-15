// pnpm dev:seed: the sessions it writes are ones the server's own gate admits, as the owner and as an everyday person.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { openIdentityDb } from "../server/identity/db.ts";
import { createIdentityGate } from "../server/identity/sessions.ts";
import { isAdministrative } from "../shared/identity/permissions.ts";
import { readDevSession } from "./dev-proxy.ts";
import { DEV_PUBLIC_URL, seedDevSession } from "./dev-seed.ts";

/** The permissions the server's own gate gives the cookie's session; null when it admits none. */
const sessionOf = (dataDir: string, cookie: string) => {
  const db = openIdentityDb(dataDir);
  try {
    const seen = createIdentityGate(db).session(cookie.slice(cookie.indexOf("=") + 1));
    return seen && [...seen.principal.permissions];
  } finally {
    db.close();
  }
};

describe("pnpm dev:seed", () => {
  it("leaves the owner's and the person's sessions for the dev proxy", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-seed-"));
    seedDevSession(dataDir);
    const owner = readDevSession(dataDir, {})!;
    const member = readDevSession(dataDir, { DMZ_DEV_AS: "member" })!;
    expect(owner).toMatchObject({ publicUrl: DEV_PUBLIC_URL, email: "owner@acme.test" });
    expect(member).toMatchObject({ publicUrl: DEV_PUBLIC_URL, email: "ana@acme.test" });
    const ownerSeen = sessionOf(dataDir, owner.cookie);
    const memberSeen = sessionOf(dataDir, member.cookie);
    expect(ownerSeen?.some(isAdministrative)).toBe(true);
    expect(memberSeen?.length).toBeGreaterThan(0);
    expect(memberSeen?.some(isAdministrative)).toBe(false);
  });

  it("run again, gives the same people fresh sessions and no new profile", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-dev-seed-"));
    seedDevSession(dataDir);
    const first = readDevSession(dataDir, { DMZ_DEV_AS: "member" })!;
    const count = () => {
      const db = openIdentityDb(dataDir);
      try {
        return {
          people: (db.prepare("SELECT COUNT(*) AS n FROM people").get() as { n: number }).n,
          profiles: (db.prepare("SELECT COUNT(*) AS n FROM profiles").get() as { n: number }).n,
        };
      } finally {
        db.close();
      }
    };
    const before = count();
    seedDevSession(dataDir);
    const again = readDevSession(dataDir, { DMZ_DEV_AS: "member" })!;
    expect(again.cookie).not.toBe(first.cookie);
    expect(count()).toEqual(before);
  });
});
