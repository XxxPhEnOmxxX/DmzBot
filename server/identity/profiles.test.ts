import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { verifyAudit } from "./audit.ts";
import { ProfileError, changeProfile, createProfile, deleteProfile, getProfile, listProfiles } from "./profiles.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let identity: ReturnType<typeof temporaryIdentity>;
let db: DatabaseSync;
beforeEach(() => { identity = temporaryIdentity(); db = identity.db; });
afterEach(() => identity.close());

const codeOf = (fn: () => unknown) => { try { fn(); } catch (error) { return error instanceof ProfileError ? error.code : String(error); } return "none"; };
const input = (name: string, permissions: Permission[] = [], requiresCode = false) => ({ name, requiresCode, permissions });
const give = (personId: string, profileId: string) => db.prepare("UPDATE people SET profile_id = ? WHERE id = ?").run(profileId, personId);

describe("factory profiles", () => {
  it("gives the Administrator all 20, the Member 5 of the 7 everyday ones and mandate.own, and the Owner everything without stored rows", () => {
    expect(getProfile(db, "admin")!.permissions.size).toBe(20);
    const member = getProfile(db, "member")!;
    expect([...member.permissions].sort()).toEqual(["bots.create", "connections.own", "mandate.own", "rooms.create", "routines.create", "tokens.create"]);
    expect(member.requiresCode).toBe(false);
    db.prepare("DELETE FROM profile_permissions WHERE profile_id = 'owner'").run();
    expect(getProfile(db, "owner")!.permissions.size).toBe(20);
    expect(getProfile(db, "owner")!.requiresCode).toBe(true);
    expect(getProfile(db, "admin")!.requiresCode).toBe(true);
  });
});

describe("creating and naming", () => {
  it("accepts 1 to 40 characters, once, ignoring case", () => {
    const p = createProfile(db, "cli", input("Financeiro", ["usage.manage"]));
    expect(p.kind).toBe("custom");
    expect(p.requiresCode).toBe(true);
    expect(codeOf(() => createProfile(db, "cli", input("financeiro")))).toBe("name");
    expect(codeOf(() => createProfile(db, "cli", input("   ")))).toBe("name");
    expect(codeOf(() => createProfile(db, "cli", input("x".repeat(41))))).toBe("name");
    expect(createProfile(db, "cli", input("x".repeat(40))).name).toHaveLength(40);
  });

  it("refuses the names the factory profiles are shown under", () => {
    for (const name of ["Owner", "ADMINISTRADOR", "administrator", "Membro", "member"]) expect(codeOf(() => createProfile(db, "cli", input(name)))).toBe("name");
  });

  it("refuses the 51st company profile", () => {
    for (let i = 0; i < 50; i += 1) createProfile(db, "cli", input(`P${i}`));
    expect(codeOf(() => createProfile(db, "cli", input("one more")))).toBe("too-many");
  });

  it("turns the code on when any administrative permission is held", () => {
    expect(createProfile(db, "cli", input("A", ["audit.view"], false)).requiresCode).toBe(true);
    expect(createProfile(db, "cli", input("B", ["rooms.create"], false)).requiresCode).toBe(false);
  });
});

describe("fixed profiles and deletion", () => {
  it("does not edit or delete the Owner, nor delete the factory ones", () => {
    const now = getProfile(db, "owner")!.updatedAt;
    expect(codeOf(() => changeProfile(db, "cli", "owner", { ...input(""), updatedAt: now }))).toBe("fixed");
    for (const id of ["owner", "admin", "member"]) expect(codeOf(() => deleteProfile(db, "cli", id))).toBe("fixed");
  });

  it("does not delete a profile somebody has, invited or disabled included, and says how many", () => {
    const p = createProfile(db, "cli", input("Temp"));
    const a = activePerson(db, "a@example.test", "member");
    const b = activePerson(db, "b@example.test", "member");
    give(a.id, p.id); give(b.id, p.id);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(b.id);
    try { deleteProfile(db, "cli", p.id); expect.unreachable(); } catch (error) {
      expect((error as ProfileError).code).toBe("in-use");
      expect((error as ProfileError).count).toBe(2);
    }
    give(a.id, "member"); give(b.id, "member");
    deleteProfile(db, "cli", p.id);
    expect(getProfile(db, p.id)).toBeNull();
  });
});

describe("changing", () => {
  it("refuses a stale updatedAt and writes nothing", () => {
    const p = createProfile(db, "cli", input("Fin", ["usage.manage"]), 1000);
    changeProfile(db, "cli", p.id, { ...input("Fin", ["usage.manage", "audit.view"]), updatedAt: 1000 }, 2000);
    const rows = db.prepare("SELECT count(*) AS n FROM audit").get()!.n;
    expect(codeOf(() => changeProfile(db, "cli", p.id, { ...input("Fin", []), updatedAt: 1000 }, 3000))).toBe("changed");
    expect(getProfile(db, p.id)!.permissions.size).toBe(2);
    expect(db.prepare("SELECT count(*) AS n FROM audit").get()!.n).toBe(rows);
  });

  it("keeps a permission this version does not know, hides it, and keeps it after a save", () => {
    const p = createProfile(db, "cli", input("Fut", ["rooms.create"]), 1000);
    db.prepare("INSERT INTO profile_permissions VALUES (?, 'future.thing')").run(p.id);
    expect([...getProfile(db, p.id)!.permissions].sort()).toEqual(["mandate.own", "rooms.create"]);
    changeProfile(db, "cli", p.id, { ...input("Fut", ["routines.create"]), updatedAt: 1000 }, 2000);
    expect(db.prepare("SELECT permission FROM profile_permissions WHERE profile_id = ? ORDER BY permission").all(p.id).map((r) => r.permission)).toEqual(["future.thing", "routines.create"]);
  });

  it("opens and saves a profile that still holds content.share, which gives nothing and stays stored", () => {
    db.prepare("INSERT OR IGNORE INTO profile_permissions VALUES ('member', 'content.share')").run();
    const before = getProfile(db, "member")!;
    expect([...before.permissions] as string[]).not.toContain("content.share");
    const saved = changeProfile(db, "cli", "member", { ...input("", ["bots.create"]), updatedAt: before.updatedAt }, before.updatedAt + 1);
    expect([...saved.permissions]).toEqual(["bots.create"]);
    expect(db.prepare("SELECT permission FROM profile_permissions WHERE profile_id = 'member' ORDER BY permission").all().map((r) => r.permission)).toEqual(["bots.create", "content.share"]);
  });

  it("names the profile in the audit: the name after the save, and the earlier one after a rename", () => {
    const details = () => db.prepare("SELECT details FROM audit WHERE event LIKE 'profile.%' ORDER BY seq").all().map((r) => JSON.parse(String(r.details)));
    const p = createProfile(db, "cli", input("Financeiro", ["rooms.create"]), 1000);
    changeProfile(db, "cli", p.id, { ...input("Financeiro", []), updatedAt: 1000 }, 2000);
    changeProfile(db, "cli", p.id, { ...input("Contas", []), updatedAt: 2000 }, 3000);
    expect(details()).toMatchObject([{ name: "Financeiro" }, { name: "Financeiro" }, { name: "Contas", previousName: "Financeiro" }]);
    expect(details()[1]).not.toHaveProperty("previousName");
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 3 });
  });

  it("leaves a factory profile's name empty in the audit, for the screen to translate", () => {
    const factory = listProfiles(db).find((profile) => profile.kind === "member")!;
    changeProfile(db, "cli", factory.id, { ...input("Another", []), updatedAt: factory.updatedAt }, 2000);
    const line = db.prepare("SELECT details FROM audit WHERE event = 'profile.changed'").get()!;
    expect(JSON.parse(String(line.details))).toMatchObject({ name: "" });
    expect(JSON.parse(String(line.details))).not.toHaveProperty("previousName");
  });

  it("records what was added and removed, in the audit, in the same transaction", () => {
    const p = createProfile(db, "cli", input("Aud", ["rooms.create", "routines.create"]), 1000);
    changeProfile(db, "cli", p.id, { ...input("Aud", ["routines.create", "tokens.create", "mandate.own"]), updatedAt: 1000 }, 2000);
    const line = db.prepare("SELECT event, details FROM audit WHERE event = 'profile.changed'").get()!;
    expect(JSON.parse(String(line.details))).toMatchObject({ added: "tokens.create", removed: "rooms.create" });
    deleteProfile(db, "cli", p.id, 3000);
    expect(db.prepare("SELECT count(*) AS n FROM audit WHERE event IN ('profile.created', 'profile.deleted')").get()!.n).toBe(2);
    expect(verifyAudit(db)).toEqual({ ok: true, rows: 3 });
  });

  it("ends the sessions without a code of whoever must now give one, even with 'never ask'; turning on only the code spares them", () => {
    const p = createProfile(db, "cli", input("Quiet", ["rooms.create"]), 1000);
    const person = activePerson(db, "q@example.test", "member");
    give(person.id, p.id);
    db.prepare("UPDATE people SET mfa_exception = 'never' WHERE id = ?").run(person.id);
    const insert = (id: string) => db.prepare("INSERT INTO sessions (id, person_id, token_hash, verified, created_at, last_used_at, expires_at, max_expires_at) VALUES (?, ?, ?, 0, 0, 0, 9, 9)").run(id, person.id, id);
    insert("s1");
    changeProfile(db, "cli", p.id, { ...input("Quiet", ["rooms.create"], true), updatedAt: 1000 }, 2000);
    expect(db.prepare("SELECT ended_at FROM sessions WHERE id = 's1'").get()!.ended_at).toBeNull();
    changeProfile(db, "cli", p.id, { ...input("Quiet", ["rooms.create", "audit.view"], true), updatedAt: 2000 }, 3000);
    expect(db.prepare("SELECT end_reason FROM sessions WHERE id = 's1'").get()!.end_reason).toBe("session_revoked");
  });

  it("lists profiles with how many people have each", () => {
    activePerson(db, "m@example.test", "member");
    const list = listProfiles(db);
    expect(list.map((p) => p.id).slice(0, 3)).toEqual(["owner", "admin", "member"]);
    expect(list.find((p) => p.id === "member")!.people).toBe(1);
  });
});

describe("the catalog", () => {
  it("is the same 19 on the Owner", () => expect([...getProfile(db, "owner")!.permissions].sort()).toEqual([...PERMISSIONS].sort()));
});
