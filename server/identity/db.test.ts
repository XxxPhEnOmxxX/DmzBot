import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openIdentityDb, withTransaction } from "./db.ts";
import { identityDbV1 } from "./test-fixtures.ts";

let dir: string;
let open: DatabaseSync[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-identity-db-"));
});

afterEach(() => {
  for (const db of open.splice(0)) db.close();
  rmSync(dir, { recursive: true, force: true });
});

const openAt = (path = dir) => {
  const db = openIdentityDb(path);
  open.push(db);
  return db;
};

describe("identity.db", () => {
  it("is born at schema 3 with the tables of the spec", () => {
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 3 });
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual(["audit", "challenges", "devices", "links", "operator_credentials", "passwords", "people", "profile_permissions", "profiles", "script_tokens", "sessions", "settings", "throttles"]);
    expect(statSync(join(dir, "identity.db")).isFile()).toBe(true);
  });

  it.skipIf(process.platform === "win32")("is readable by its owner only", () => {
    openAt();
    expect(statSync(join(dir, "identity.db")).mode & 0o777).toBe(0o600);
  });

  it("opens again without rebuilding", () => {
    openAt().prepare("INSERT INTO settings (key, value) VALUES ('k', 'v')").run();
    expect(openAt().prepare("SELECT value FROM settings WHERE key = 'k'").get()).toEqual({ value: "v" });
  });

  it("refuses a file written by a newer version, and says why", () => {
    const newer = new DatabaseSync(join(dir, "identity.db"));
    newer.exec("PRAGMA user_version = 4");
    newer.close();
    expect(() => openIdentityDb(dir)).toThrow(/identity\.db was written by a newer version of DmzBot \(schema 4, this build knows 3\)/);
  });

  it("refuses a file that is not a database, and says which", () => {
    writeFileSync(join(dir, "identity.db"), "this is not a database, only synthetic text ".repeat(20));
    expect(() => openIdentityDb(dir)).toThrow(/identity\.db could not be read/);
  });

  it("allows one owner only", () => {
    const db = openAt();
    const insert = db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', ?, 'active', 0, 0)");
    insert.run("1", "a@example.test", "owner");
    insert.run("2", "b@example.test", "admin");
    expect(() => insert.run("3", "c@example.test", "owner")).toThrow();
  });
});

describe("migration from schema 1", () => {
  const seed = (db: DatabaseSync, membersAskForCode: boolean) => {
    const person = db.prepare("INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES (?, ?, '', ?, ?, 0, 0)");
    person.run("o", "o@example.test", "owner", "invited");
    person.run("a", "a@example.test", "admin", "active");
    person.run("m", "m@example.test", "member", "active");
    db.prepare("INSERT INTO sessions (id, person_id, token_hash, scopes, verified, created_at, last_used_at, expires_at, max_expires_at) VALUES ('s', 'm', 'h', 'client', 0, 0, 0, 9, 9)").run();
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, scopes, created_at, expires_at) VALUES ('t', 'a', 'n', 'th', 'p', 'client', 0, 9)").run();
    if (membersAskForCode) db.prepare("INSERT INTO settings VALUES ('mfa_for_members', '1')").run();
  };

  it("opens a version 1 file at 3 with everything kept and the members' code rule moved to the Member profile", () => {
    const old = identityDbV1(dir);
    seed(old, true);
    old.close();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 3 });
    expect(db.prepare("SELECT id, profile_id FROM people ORDER BY id").all().map((r) => [r.id, r.profile_id])).toEqual([["a", "admin"], ["m", "member"], ["o", "owner"]]);
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(1);
    expect(db.prepare("SELECT permissions FROM script_tokens WHERE id = 't'").get()!.permissions).toBe("");
    expect(db.prepare("SELECT id, requires_code FROM profiles ORDER BY id").all().map((r) => [r.id, r.requires_code])).toEqual([["admin", 1], ["member", 1], ["owner", 1]]);
    expect(db.prepare("SELECT count(*) AS n FROM profile_permissions WHERE profile_id = 'admin'").get()!.n).toBe(18);
    expect(db.prepare("SELECT count(*) AS n FROM profile_permissions WHERE profile_id = 'member'").get()!.n).toBe(5);
  });

  it("leaves the Member without the code when the server did not ask it of members", () => {
    const old = identityDbV1(dir);
    seed(old, false);
    old.close();
    expect(openAt().prepare("SELECT requires_code FROM profiles WHERE id = 'member'").get()!.requires_code).toBe(0);
  });

  it("stays at version 1 and says why when the migration fails midway", () => {
    const old = identityDbV1(dir);
    old.exec("CREATE TABLE profile_permissions (stray TEXT)");
    old.close();
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 2.*stays at schema 1/);
    const again = new DatabaseSync(join(dir, "identity.db"));
    open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE name = 'profiles'").all()).toEqual([]);
  });
});

describe("withTransaction", () => {
  const count = (db: DatabaseSync) => db.prepare("SELECT count(*) AS n FROM settings").get()!.n;

  it("commits what returns and rolls back what throws", () => {
    const db = openAt();
    expect(withTransaction(db, () => db.prepare("INSERT INTO settings VALUES ('a', '1')").run().changes)).toBe(1);
    expect(() =>
      withTransaction(db, () => {
        db.prepare("INSERT INTO settings VALUES ('b', '2')").run();
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(count(db)).toBe(1);
    expect(db.isTransaction).toBe(false);
  });

  it("joins the caller's transaction instead of nesting one", () => {
    const db = openAt();
    expect(() =>
      withTransaction(db, () => {
        withTransaction(db, () => db.prepare("INSERT INTO settings VALUES ('a', '1')").run());
        throw new Error("outer");
      }),
    ).toThrow("outer");
    expect(count(db)).toBe(0);
  });
});
