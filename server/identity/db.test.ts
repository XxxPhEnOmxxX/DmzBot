import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openIdentityDb, withTransaction } from "./db.ts";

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
  it("is born at schema 1 with the tables of the spec", () => {
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual(["audit", "challenges", "devices", "links", "passwords", "people", "script_tokens", "sessions", "settings", "throttles"]);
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
    newer.exec("PRAGMA user_version = 2");
    newer.close();
    expect(() => openIdentityDb(dir)).toThrow(/identity\.db was written by a newer version of DmzBot \(schema 2, this build knows 1\)/);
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
