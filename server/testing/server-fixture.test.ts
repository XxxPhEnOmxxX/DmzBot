import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isAdministrative } from "../../shared/identity/permissions.ts";
import { openIdentityDb } from "../identity/db.ts";
import { IDENTITY_SESSION_COOKIE } from "../identity/server-mode.ts";
import { createIdentityGate } from "../identity/sessions.ts";
import { seedFixturePerson, seedIdentity } from "./server-fixture.ts";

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

describe("seedFixturePerson", () => {
  it("stands in for a paired device: a member holds no administrative permission, an admin does", () => {
    const member = seedFixturePerson(dataDir, "http://127.0.0.1:9", { profile: "member" });
    const admin = seedFixturePerson(dataDir, "http://127.0.0.1:9", { profile: "admin" });
    const asMember = asTheServerSees(member.cookie, member.token);
    const asAdmin = asTheServerSees(admin.cookie, admin.token);
    expect(asMember.session?.personId).toBe(member.person.id);
    expect(asMember.session?.permissions.length).toBeGreaterThan(0);
    expect(asMember.session?.permissions.some(isAdministrative)).toBe(false);
    expect(asAdmin.session?.personId).toBe(admin.person.id);
    expect(asAdmin.session?.permissions.some(isAdministrative)).toBe(true);
    expect(member.person.id).not.toBe(admin.person.id);
  });

  it("sends its requests with its own session, through the reverse proxy", async () => {
    const seen: IncomingHttpHeaders[] = [];
    const server = createServer((req, res) => { seen.push(req.headers); res.writeHead(200, { "content-type": "application/json" }).end("{}"); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server did not bind a TCP port");
    try {
      const person = seedFixturePerson(dataDir, `http://127.0.0.1:${address.port}`, { profile: "member", name: "Ana" });
      expect(person.person.name).toBe("Ana");
      expect(await person.api("GET", "/api/bots")).toEqual({ status: 200, body: {} });
      expect(seen[0]).toMatchObject({ cookie: person.cookie, host: "dmz.example.test" });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
