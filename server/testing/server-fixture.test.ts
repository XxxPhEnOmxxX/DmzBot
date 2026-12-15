import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isAdministrative } from "../../shared/identity/permissions.ts";
import { openIdentityDb } from "../identity/db.ts";
import { IDENTITY_SESSION_COOKIE } from "../identity/server-mode.ts";
import { createIdentityGate } from "../identity/sessions.ts";
import { seedIdentity } from "./server-fixture.ts";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "dmz-server-fixture-")); });
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

/** What the server's own gate makes of a seeded cookie and token. */
function asTheServerSees(cookie: string, token: string) {
  const db = openIdentityDb(dataDir);
  try {
    const gate = createIdentityGate(db);
    const session = gate.session(cookie.slice(`${IDENTITY_SESSION_COOKIE}=`.length));
    const script = gate.scriptToken(token);
    return {
      session: session && { personId: session.principal.personId, permissions: [...session.principal.permissions] },
      script: script && { personId: script.principal.personId, permissions: [...script.principal.permissions], scopes: script.scopes },
    };
  } finally {
    db.close();
  }
}

describe("seedIdentity", () => {
  it("gives each person a cookie and a token of that same person", () => {
    const [owner, member] = seedIdentity({ dataDir, people: [{ profile: "owner" }, { profile: "member" }] });
    for (const seeded of [owner!, member!]) {
      expect(seeded.cookie.startsWith(`${IDENTITY_SESSION_COOKIE}=`)).toBe(true);
      expect(seeded.token).toMatch(/^dmzt_/);
      const seen = asTheServerSees(seeded.cookie, seeded.token);
      expect(seen.session?.personId).toBe(seeded.person.id);
      expect(seen.script?.personId).toBe(seeded.person.id);
    }
    expect(owner!.person.id).not.toBe(member!.person.id);
    expect(owner!.person.email).toMatch(/@acme\.test$/);
  });

  it("never puts an administrative permission on the token, even the owner's", () => {
    const [owner] = seedIdentity({ dataDir, people: [{ profile: "owner" }] });
    const seen = asTheServerSees(owner!.cookie, owner!.token);
    expect(seen.session?.permissions.some(isAdministrative)).toBe(true);
    expect(seen.script?.permissions.length).toBeGreaterThan(0);
    expect(seen.script?.permissions.filter(isAdministrative)).toEqual([]);
    expect(seen.script?.scopes).toEqual(["client"]);
  });
});
