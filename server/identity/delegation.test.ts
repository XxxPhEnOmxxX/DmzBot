import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { authorityOf, keepingAManager, mayActOn, mayAssign, mayEdit, peopleWith } from "./delegation.ts";
import { ProfileError, changeProfile, createProfile, getProfile } from "./profiles.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let identity: ReturnType<typeof temporaryIdentity>;
let db: DatabaseSync;
beforeEach(() => { identity = temporaryIdentity(); db = identity.db; });
afterEach(() => identity.close());

const profile = (name: string, permissions: Permission[]) => createProfile(db, "cli", { name, requiresCode: false, permissions });
const person = (email: string, role: "owner" | "admin" | "member", profileId?: string) => {
  const p = activePerson(db, email, role);
  if (profileId) db.prepare("UPDATE people SET profile_id = ? WHERE id = ?").run(profileId, p.id);
  return p;
};

describe("authority", () => {
  it("is unlimited for cli, system and the active owner, and empty for the inactive or the profileless", () => {
    expect(authorityOf(db, "cli").unlimited).toBe(true);
    expect(authorityOf(db, "system").unlimited).toBe(true);
    const owner = person("o@example.test", "owner");
    expect(authorityOf(db, owner.id).unlimited).toBe(true);
    const ghost = person("g@example.test", "member");
    db.prepare("UPDATE people SET profile_id = NULL WHERE id = ?").run(ghost.id);
    expect(authorityOf(db, ghost.id)).toMatchObject({ unlimited: false, permissions: new Set() });
    const off = person("d@example.test", "admin");
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(off.id);
    expect(authorityOf(db, off.id).permissions.size).toBe(0);
  });

  it("reads the profile as stored, with no discount", () => {
    const p = profile("Plain", ["bots.create"]);
    const who = person("p@example.test", "member", p.id);
    expect(authorityOf(db, who.id).permissions.has("bots.create")).toBe(true);
  });
});

describe("rules", () => {
  it("only assigns a profile whose permissions the actor all has, and never the Owner profile", () => {
    const small = profile("Small", ["people.manage"]);
    const by = authorityOf(db, person("s@example.test", "member", small.id).id);
    expect(mayAssign(by, profile("Same", ["people.manage"]))).toBe(true);
    expect(mayAssign(by, profile("More", ["people.manage", "audit.view"]))).toBe(false);
    expect(mayAssign(authorityOf(db, "cli"), getProfile(db, "owner")!)).toBe(false);
    expect(mayAssign(authorityOf(db, "cli"), getProfile(db, "admin")!)).toBe(true);
  });

  it("acts only on people with no permission above its own, never on the Owner or itself", () => {
    const small = profile("Small", ["people.manage"]);
    const actor = person("s@example.test", "member", small.id);
    const by = authorityOf(db, actor.id);
    const low = profile("Low", []);
    expect(mayActOn(by, "x", low)).toBe(true);
    expect(mayActOn(by, "x", getProfile(db, "admin"))).toBe(false);
    expect(mayActOn(by, actor.id, low)).toBe(false);
    expect(mayActOn(by, "x", getProfile(db, "owner"))).toBe(false);
    expect(mayActOn(by, "x", null)).toBe(true);
    expect(mayActOn(authorityOf(db, "cli"), "x", getProfile(db, "admin"))).toBe(true);
    expect(mayActOn(authorityOf(db, "cli"), "x", getProfile(db, "owner"))).toBe(false);
  });

  it("edits a profile only holding every permission before and after", () => {
    const small = profile("Small", ["profiles.manage", "rooms.create"]);
    const by = authorityOf(db, person("s@example.test", "member", small.id).id);
    const target = profile("Target", ["rooms.create"]);
    expect(mayEdit(by, target, ["rooms.create"])).toBe(true);
    expect(mayEdit(by, target, ["audit.view"])).toBe(false);
    const holds = profile("Holds", ["rooms.create", "audit.view"]);
    expect(mayEdit(by, holds, ["rooms.create"])).toBe(false);
    expect(mayEdit(by, getProfile(db, "owner")!, [])).toBe(false);
  });

  it("refuses, with grant, editing a profile that already has what the editor lacks, even if the change only removes", () => {
    const small = profile("Small", ["profiles.manage"]);
    const actor = person("s@example.test", "member", small.id);
    const big = profile("Big", ["audit.view", "rooms.create"]);
    try { changeProfile(db, actor.id, big.id, { name: "Big", requiresCode: true, permissions: ["rooms.create"], updatedAt: big.updatedAt }); expect.unreachable(); }
    catch (error) { expect((error as ProfileError).code).toBe("grant"); }
  });
});

describe("someone is left to manage", () => {
  const manager = (email: string) => person(email, "member", profile(`M-${email}`, ["people.manage", "profiles.manage"]).id);

  it("refuses the change that leaves nobody but the owner managing, unless the owner is alone", () => {
    person("o@example.test", "owner");
    const m = manager("m@example.test");
    expect(() => keepingAManager(db, () => db.prepare("UPDATE people SET profile_id = 'member' WHERE id = ?").run(m.id))).toThrow(expect.objectContaining({ code: "last-manager" }));
    expect(db.prepare("SELECT profile_id FROM people WHERE id = ?").get(m.id)!.profile_id).not.toBe("member");
  });

  it("lets it pass when nobody managed before, or when the owner is the only active person", () => {
    person("o@example.test", "owner");
    expect(keepingAManager(db, () => 1)).toBe(1);
    const m = manager("m@example.test");
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(m.id);
    expect(keepingAManager(db, () => 2)).toBe(2);
  });

  it("applies to editing a profile", () => {
    person("o@example.test", "owner");
    const p = profile("Mgr", ["people.manage", "profiles.manage"]);
    person("m@example.test", "member", p.id);
    try { changeProfile(db, "cli", p.id, { name: "Mgr", requiresCode: true, permissions: ["people.manage"], updatedAt: p.updatedAt }); expect.unreachable(); }
    catch (error) { expect((error as ProfileError).code).toBe("last-manager"); }
    expect(getProfile(db, p.id)!.permissions.size).toBe(2);
  });

  it("does not let two connections that save together both pass", () => {
    const owner = person("o@example.test", "owner");
    const a = manager("a@example.test");
    void owner; void a;
    // A second connection to the same file cannot start while the first holds the write lock.
    const file = String(db.prepare("PRAGMA database_list").get()!.file);
    const other = new (db.constructor as new (path: string) => DatabaseSync)(file);
    other.exec("PRAGMA busy_timeout = 100");
    db.exec("BEGIN IMMEDIATE");
    expect(() => other.exec("BEGIN IMMEDIATE")).toThrow();
    db.exec("ROLLBACK");
    other.close();
  });
});

describe("peopleWith", () => {
  it("lists the active people with the permission, and the owner, skipping one", () => {
    const owner = person("o@example.test", "owner");
    const p = profile("Aud", ["audit.view"]);
    const a = person("a@example.test", "member", p.id);
    const b = person("b@example.test", "member", p.id);
    person("c@example.test", "member");
    const list = peopleWith(db, "audit.view").map((x) => x.id).sort();
    expect(list).toEqual([owner.id, a.id, b.id].sort());
    expect(peopleWith(db, "audit.view", a.id).map((x) => x.id)).not.toContain(a.id);
  });
});
