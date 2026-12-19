import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createIdentityGate, createSession } from "./identity/sessions.ts";
import { activePerson, temporaryIdentity } from "./identity/test-fixtures.ts";
import { personKey, personKeyOf } from "./person-key.ts";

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
});
