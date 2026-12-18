import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createIdentityGate, createSession } from "./identity/sessions.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { personKey, personKeyOf } from "./person-key.ts";
import { SessionRegistry } from "./sessions.ts";

describe("the key of a person of server mode", () => {
  const signedIn = (db: ReturnType<typeof temporaryIdentity>["db"], person: ReturnType<typeof activePerson>) => {
    const { token } = createSession(db, { person, deviceId: null, verified: false });
    return () => createIdentityGate(db).session(token)!.record;
  };

  it("comes from the id in identity.db, so it survives a change of e-mail", () => {
    const { db, close } = temporaryIdentity();
    const person = activePerson(db, "before@acme.test", "member");
    const read = signedIn(db, person);
    const key = personKey(read());
    db.prepare("UPDATE people SET email = 'after@acme.test' WHERE id = ?").run(person.id);
    expect(read().email).toBe("after@acme.test");
    expect(personKey(read())).toBe(key);
    expect(personKeyOf(person.id)).toBe(key);
    expect(key).toBe(`p_${createHash("sha256").update(`person:${person.id}`).digest("base64url").slice(0, 22)}`);
    close();
  });

  it("is each person's own, in the shape keys have today", () => {
    const { db, close } = temporaryIdentity();
    const one = personKey(signedIn(db, activePerson(db, "one@acme.test", "member"))());
    const two = personKey(signedIn(db, activePerson(db, "two@acme.test", "member"))());
    expect(one).not.toBe(two);
    for (const key of [one, two]) expect(key).toMatch(/^p_[\w-]{22}$/);
    close();
  });

  it("leaves a session without the mark on the key of its e-mail", () => {
    const byEmail = personKey({ id: "", email: "me@acme.test" });
    expect(personKey({ id: "s1", email: "me@acme.test", userId: "person-1" })).toBe(byEmail);
    expect(byEmail).not.toBe(personKeyOf("person-1"));
  });

  it("is never turned on by local mode's sessions file or by what a sign-in is issued with", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-person-key-"));
    const file = join(dir, "sessions.json"), token = "dmz_sess_synthetic-token-for-the-test", now = Date.now();
    writeFileSync(file, JSON.stringify({ version: 1, sessions: [{
      id: "s1", tokenHash: createHash("sha256").update(token).digest("hex"), label: "laptop", scopes: ["client"],
      createdAt: now, lastSeenAt: now, expiresAt: now + 60_000, userId: "person-1", email: "me@acme.test", identityPerson: true,
    }] }));
    const registry = new SessionRegistry({ file, emailScopes: () => ["client"] });
    const stored = registry.authenticate(token)!;
    const input = { label: "phone", scopes: ["client" as const], email: "me@acme.test", userId: "person-1", identityPerson: true };
    const issued = registry.issue(input);
    for (const session of [stored, registry.authenticate(issued.token)!]) {
      expect(session).not.toHaveProperty("identityPerson");
      expect(personKey(session)).toBe(personKey({ id: "", email: "me@acme.test" }));
    }
    registry.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
