import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ADMINISTRATIVE_PERMISSIONS } from "../../shared/identity/permissions.ts";
import { createChanges } from "../studio/changes.ts";
import { agentLinkStore } from "./agent-links.ts";
import { openIdentityDb, withTransaction } from "./db.ts";
import { createOrg } from "./org.ts";
import { activePerson, identityDbV1 } from "./test-fixtures.ts";

let dir: string;
let open: DatabaseSync[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-identity-db-"));
});

afterEach(() => {
  for (const db of open.splice(0)) db.close();
  rmSync(dir, { recursive: true, force: true });
});

const DROP_ORG = "DROP TABLE org_coordinators; DROP TABLE org_unit_people; DROP TABLE org_units; DROP TABLE org_version";

const openAt = (path = dir) => {
  const db = openIdentityDb(path);
  open.push(db);
  return db;
};

describe("identity.db", () => {
  it("is born at the latest schema with the tables of the spec", () => {
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual(["agent_links", "audit", "bot_operators", "challenges", "devices", "links", "messenger_channels", "messenger_codes", "messenger_group_bots", "messenger_group_tools", "messenger_groups", "messenger_links", "messenger_people", "messenger_renames", "messenger_templates", "messenger_trigger_groups", "messenger_triggers", "operator_credentials", "org_changes", "org_coordinators", "org_layout", "org_unit_people", "org_unit_work", "org_units", "org_version", "passwords", "people", "person_arrival_channels", "person_arrivals", "person_email_proofs", "profile_permissions", "profiles", "resource_grants", "script_tokens", "sessions", "settings", "throttles"]);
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
    newer.exec("PRAGMA user_version = 22");
    newer.close();
    expect(() => openIdentityDb(dir)).toThrow(/identity\.db was written by a newer version of DmzBot \(schema 22, this build knows 21\)/);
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
    db.prepare("INSERT INTO sessions (id, person_id, token_hash, verified, created_at, last_used_at, expires_at, max_expires_at) VALUES ('s', 'm', 'h', 0, 0, 0, 9, 9)").run();
    db.prepare("INSERT INTO script_tokens (id, person_id, name, token_hash, prefix, created_at, expires_at) VALUES ('t', 'a', 'n', 'th', 'p', 0, 9)").run();
    if (membersAskForCode) db.prepare("INSERT INTO settings VALUES ('mfa_for_members', '1')").run();
  };

  it("opens a version 1 file at the latest with everything kept and the members' code rule moved to the Member profile", () => {
    const old = identityDbV1(dir);
    seed(old, true);
    old.close();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT id, profile_id FROM people ORDER BY id").all().map((r) => [r.id, r.profile_id])).toEqual([["a", "admin"], ["m", "member"], ["o", "owner"]]);
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(1);
    expect(db.prepare("SELECT permissions FROM script_tokens WHERE id = 't'").get()!.permissions).toBe("");
    expect(db.prepare("SELECT id, requires_code FROM profiles ORDER BY id").all().map((r) => [r.id, r.requires_code])).toEqual([["admin", 1], ["member", 1], ["owner", 1]]);
    expect(db.prepare("SELECT count(*) AS n FROM profile_permissions WHERE profile_id = 'admin'").get()!.n).toBe(20);
    expect(db.prepare("SELECT count(*) AS n FROM profile_permissions WHERE profile_id = 'member'").get()!.n).toBe(6);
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

describe("agent_links, schema 4", () => {
  const add = (db: DatabaseSync, over: Record<string, string | number | null> = {}) => {
    db.prepare("INSERT OR IGNORE INTO people (id, email, name, role, state, created_at, updated_at) VALUES ('p', 'p@example.test', '', 'member', 'active', 0, 0)").run();
    const row: Record<string, string | number | null> = { id: "l1", from_kind: "person", from_id: "p", to_kind: "bot", to_id: "b", can: "ask", state: "pending", requested_by: "p", created_at: 0, updated_at: 0, ...over };
    const columns = Object.keys(row);
    db.prepare(`INSERT INTO agent_links (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...Object.values(row));
  };

  it("is added empty to a file at schema 3", () => {
    const old = openAt();
    old.exec(`DROP TABLE agent_links; ${DROP_ORG}; PRAGMA user_version = 3`);
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT count(*) AS n FROM agent_links").get()!.n).toBe(0);
  });

  it("takes a kind and an id at both ends, and says who of a group is in", () => {
    const db = openAt();
    add(db);
    add(db, { id: "l2", from_kind: "group", from_id: "g", from_scope: "people" });
    add(db, { id: "l3", to_kind: "group", to_id: "g", to_scope: "bots-coordinator" });
    add(db, { id: "l4", from_kind: "external", from_id: "x" });
  });

  it.each([
    ["an unknown kind", { from_kind: "team" }],
    ["a group without saying who is in", { from_kind: "group" }],
    ["a scope on something that is not a group", { to_scope: "bots-all" }],
    ["the same end twice", { from_kind: "bot", from_id: "b" }],
    ["nothing it can do", { can: "" }],
    ["an active link nobody granted", { state: "active" }],
    ["an ended link with no end time", { state: "ended" }],
    ["something released in the requester's mode", { released: '{"sources":["memory"]}' }],
    ["no rounds at all", { max_rounds: 0 }],
    ["a person who does not exist", { requested_by: "nobody" }],
  ])("refuses %s", (_name, over) => {
    expect(() => add(openAt(), over)).toThrow();
  });

  it("keeps one living link for a pair and a direction", () => {
    const db = openAt();
    add(db, { from_kind: "group", from_id: "g", from_scope: "people" });
    expect(() => add(db, { id: "l2", from_kind: "group", from_id: "g", from_scope: "people" })).toThrow();
    add(db, { id: "l3", from_kind: "group", from_id: "g", from_scope: "bots-all" });
    db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1 WHERE id = 'l1'").run();
    add(db, { id: "l4", from_kind: "group", from_id: "g", from_scope: "people" });
  });
});

describe("groups, schema 5", () => {
  /** A file as schema 4 left it, with data: an administrator, a link, and profiles with all and with part of the administrative permissions. */
  const atSchema4 = () => {
    const old = openAt();
    old.exec(`${DROP_ORG}; DELETE FROM profile_permissions WHERE permission IN ('org.manage', 'mandate.own'); DROP TRIGGER profiles_own_agent; PRAGMA user_version = 4`);
    old.exec(`
      INSERT INTO profiles (id, kind, name, requires_code, created_at, updated_at) VALUES ('full', 'custom', 'Full', 1, 0, 0), ('part', 'custom', 'Part', 1, 0, 0);
      INSERT INTO profile_permissions SELECT 'full', permission FROM profile_permissions WHERE profile_id = 'admin';
      INSERT INTO profile_permissions VALUES ('part', 'bots.manage'), ('part', 'people.manage');
      INSERT INTO people (id, email, name, role, state, profile_id, created_at, updated_at) VALUES ('p', 'p@example.test', '', 'member', 'active', 'admin', 0, 0);
      INSERT INTO agent_links (id, from_kind, from_id, to_kind, to_id, can, state, requested_by, created_at, updated_at) VALUES ('l', 'person', 'p', 'bot', 'b', 'ask', 'pending', 'p', 0, 0);
    `);
    return old;
  };
  const holders = (db: DatabaseSync) =>
    db.prepare("SELECT profile_id FROM profile_permissions WHERE permission = 'org.manage' ORDER BY profile_id").all().map((r) => r.profile_id);

  it("opens a version 4 file at the latest, gives org.manage to the Administrator and whoever held every administrative permission, and keeps the data", () => {
    atSchema4();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(holders(db)).toEqual(["admin", "full"]);
    const full = db.prepare("SELECT permission FROM profile_permissions WHERE profile_id = 'full'").all().map((r) => r.permission);
    expect(full).toEqual(expect.arrayContaining([...ADMINISTRATIVE_PERMISSIONS]));
    expect(db.prepare("SELECT count(*) AS n FROM agent_links").get()!.n).toBe(1);
    expect(db.prepare("SELECT version FROM org_version").all()).toEqual([{ version: 0 }]);
    expect(db.prepare("SELECT count(*) AS n FROM org_units").get()!.n).toBe(0);
  });

  it("stays at version 4 and says why when the migration fails midway", () => {
    atSchema4().exec("CREATE TABLE org_version (stray TEXT)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 5.*stays at schema 4/);
    const again = new DatabaseSync(join(dir, "identity.db"));
    open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 4 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE name = 'org_units'").all()).toEqual([]);
    expect(holders(again)).toEqual([]);
  });
});

describe("own agent, schema 6", () => {
  const holders = (db: DatabaseSync) =>
    db.prepare("SELECT profile_id FROM profile_permissions WHERE permission = 'mandate.own' ORDER BY profile_id").all().map((r) => r.profile_id);

  it("gives mandate.own to every profile it finds and to every profile made later", () => {
    const db = openAt();
    expect(holders(db)).toEqual(["admin", "member", "owner"]);
    db.prepare("INSERT INTO profiles (id, kind, name, requires_code, created_at, updated_at) VALUES ('x', 'custom', 'X', 0, 0, 0)").run();
    expect(holders(db)).toEqual(["admin", "member", "owner", "x"]);
  });
});

describe("org_layout and org_changes, schema 9", () => {
  const atSchema8 = () => {
    const old = openAt();
    old.exec("DROP TABLE org_layout; DROP TABLE org_changes; PRAGMA user_version = 8");
    old.exec(`
      INSERT INTO org_units (id, name, created_at, updated_at) VALUES ('ops', 'Ops', 0, 0);
      INSERT INTO bot_operators (bot_id, operator, granted_by, granted_at) VALUES ('b', 'person:p', 'p', 0);
      UPDATE org_version SET version = 7;
    `);
    return old;
  };

  it("are added empty to a file at schema 8, which keeps its data", () => {
    atSchema8();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    for (const table of ["org_layout", "org_changes"]) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n).toBe(0);
    expect(db.prepare("SELECT name FROM org_units").all()).toEqual([{ name: "Ops" }]);
    expect(db.prepare("SELECT operator FROM bot_operators").all()).toEqual([{ operator: "person:p" }]);
    expect(db.prepare("SELECT version FROM org_version").get()).toEqual({ version: 7 });
  });

  it("are not made again by the next opening", () => {
    atSchema8();
    openAt().exec(`
      INSERT INTO org_layout (node, parent, side, rank, "by", at) VALUES ('unit:ops', 'company', 'left', 0, 'p', 1);
      INSERT INTO org_changes (id, at, "by", via, operations, org_version) VALUES ('c', 1, 'p', 'screen', '[]', 7);
    `);
    const again = openAt();
    expect(again.prepare("SELECT node FROM org_layout").all()).toEqual([{ node: "unit:ops" }]);
    expect(again.prepare("SELECT id, bot_id, undo, undone_at FROM org_changes").all()).toEqual([{ id: "c", bot_id: null, undo: null, undone_at: null }]);
  });

  it("stays at version 8 and says why when the migration fails midway", () => {
    atSchema8().exec("CREATE TABLE org_changes (stray TEXT)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 9.*stays at schema 8/);
    const again = new DatabaseSync(join(dir, "identity.db"));
    open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 8 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE name = 'org_layout'").all()).toEqual([]);
  });

  it.each([
    ["a side that is neither", `INSERT INTO org_layout (node, parent, side, rank, "by", at) VALUES ('n', 'company', 'up', 0, 'p', 1)`],
    ["an undone change without who undid it", `INSERT INTO org_changes (id, at, "by", via, operations, org_version, undone_at) VALUES ('c', 1, 'p', 'screen', '[]', 1, 2)`],
  ])("refuse %s", (_name, sql) => {
    expect(() => openAt().exec(sql)).toThrow(/CHECK/);
  });
});

describe("where the card of a change of the structure is, schema 21", () => {
  it("is added empty to a file at schema 20, which keeps its changes", () => {
    openAt().exec(`
      INSERT INTO org_changes (id, at, "by", via, operations, org_version) VALUES ('c', 1, 'p', 'screen', '[]', 7);
      ALTER TABLE org_changes DROP COLUMN origin;
      PRAGMA user_version = 20;
    `);
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT id, origin FROM org_changes").all()).toEqual([{ id: "c", origin: null }]);
    expect(openAt().prepare("SELECT count(*) AS n FROM org_changes").get(), "opening it again changes nothing").toEqual({ n: 1 });
  });
});

describe("a group being put together, a link of the administration and what a change touched, schema 15", () => {
  let p: string;
  const atSchema14 = (more = "") => {
    const old = openAt();
    p = activePerson(old, "p@x.test", "member").id;
    old.exec(`
    INSERT INTO org_units (id, name, created_at, updated_at) VALUES ('ops', 'Ops', 0, 0);
    INSERT INTO agent_links (id, from_kind, from_id, to_kind, to_id, can, state, requested_by, granted_by, granted_at, created_at, updated_at) VALUES ('l', 'person', 'q', 'person', '${p}', 'ask', 'active', '${p}', '${p}', 1, 1, 1);
    INSERT INTO org_changes (id, at, "by", via, operations, org_version) VALUES ('c', 1, 'p', 'screen', '[]', 7);
    ALTER TABLE org_units DROP COLUMN assembling; ALTER TABLE org_changes DROP COLUMN touched;
    ALTER TABLE agent_links DROP COLUMN reader_id; ALTER TABLE agent_links DROP COLUMN made_by; ALTER TABLE agent_links DROP COLUMN origin;
    PRAGMA user_version = 14; ${more}`);
  };

  it("reads what was there as working, agreed between the two sides and with nothing kept of what it touched", () => {
    atSchema14();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(createOrg(db).read().units.get("ops")).toMatchObject({ name: "Ops", assembling: false });
    expect(agentLinkStore(db).get("l")).toMatchObject({ origin: "agreed", madeBy: null, readerId: null, grantedBy: p });
    expect(createChanges(db).find("c")).toMatchObject({ touched: [], orgVersion: 7 });
  });

  it("is not made again by the next opening", () => {
    atSchema14();
    openAt().exec(`UPDATE org_units SET assembling = 1; UPDATE agent_links SET origin = 'administration', made_by = '${p}', reader_id = '${p}'`);
    const again = openAt();
    expect(createOrg(again).read().units.get("ops")!.assembling).toBe(true);
    expect(agentLinkStore(again).get("l")).toMatchObject({ origin: "administration", madeBy: p, readerId: p });
  });

  it("stays at version 14, whole, and says why when the migration fails midway", () => {
    atSchema14("ALTER TABLE org_changes RENAME TO kept_aside");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 15.*stays at schema 14/);
    const again = new DatabaseSync(join(dir, "identity.db"));
    open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 14 });
    expect(again.prepare("SELECT name FROM pragma_table_info('org_units') WHERE name = 'assembling'").all()).toEqual([]);
  });

  it.each([
    ["an origin nobody knows", "UPDATE agent_links SET origin = 'other'"],
    ["a link of the administration that nobody made", "UPDATE agent_links SET origin = 'administration'"],
    ["a group half put together", "UPDATE org_units SET assembling = 2"],
  ])("refuses %s", (_name, sql) => {
    atSchema14();
    expect(() => openAt().exec(sql)).toThrow(/CHECK/);
  });
});

describe("what a link of a messenger keeps since schemas 13 and 14", () => {
  const links = "INSERT INTO messenger_channels (id, kind, name, place, created_by, created_at, updated_at) VALUES ('c', 'simulated', 'Sales', 'company', 'p', 1, 1); INSERT INTO messenger_links (id, channel, bot_id, permissions, is_default, created_by, created_at, updated_at) VALUES ('l', 'c', 'b', '[\"start-user\"]', 1, 'p', 1, 1)";
  const old = (more = "") => openAt().exec(`${links}; ALTER TABLE messenger_links DROP COLUMN start_rule; ALTER TABLE messenger_links DROP COLUMN idle_hours; PRAGMA user_version = 12; ${more}`);

  it("is added to a file at schema 12, which keeps its links and gives them no rule", () => {
    old();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT id, permissions, idle_hours, start_rule FROM messenger_links").all()).toEqual([{ id: "l", permissions: '["start-user"]', idle_hours: null, start_rule: null }]);
  });

  it("is added too to a file that already was at schema 13", () => {
    old("ALTER TABLE messenger_links ADD COLUMN idle_hours INTEGER; UPDATE messenger_links SET idle_hours = 5; PRAGMA user_version = 13");
    expect(openAt().prepare("SELECT idle_hours, start_rule FROM messenger_links").all()).toEqual([{ idle_hours: 5, start_rule: null }]);
  });
});

describe("the groups of the messengers, schema 12", () => {
  const TABLES = ["messenger_group_tools", "messenger_group_bots", "messenger_groups"], TIMES = "created_at, updated_at";
  const atSchema11 = () => {
    const old = openAt();
    old.exec(`${TABLES.map((table) => `DROP TABLE ${table}`).join("; ")}; PRAGMA user_version = 11`);
    old.exec(`INSERT INTO messenger_channels (id, kind, name, place, created_by, ${TIMES}) VALUES ('c', 'simulated', 'Sales', 'company', 'p', 1, 1)`);
    return old;
  };
  const filled = () => {
    const db = openAt();
    db.exec(`
      INSERT INTO messenger_channels (id, kind, name, place, created_by, ${TIMES}) VALUES ('c', 'simulated', 'Sales', 'company', 'p', 1, 1);
      INSERT INTO messenger_groups (id, channel, conversation, state, mode, responsible, ${TIMES}) VALUES ('g', 'c', 'v', 'active', 'called', 'p', 1, 1);
      INSERT INTO messenger_group_bots (group_id, bot, main) VALUES ('g', 'b', 1);
      INSERT INTO messenger_group_tools (group_id, bot, connection, mark, reads) VALUES ('g', 'b', 'crm', 'act', '[]');
    `);
    return db;
  };

  it("are added empty to a file at schema 11, which keeps its data", () => {
    atSchema11();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    for (const table of TABLES) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
    expect(db.prepare("SELECT name FROM messenger_channels").all()).toEqual([{ name: "Sales" }]);
  });

  it("leave the file whole at version 11, and say why, when the migration fails midway", () => {
    atSchema11().exec("CREATE TABLE messenger_group_bots (stray TEXT)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 12.*stays at schema 11/);
    const again = new DatabaseSync(join(dir, "identity.db"));
    open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 11 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE name = 'messenger_groups'").all()).toEqual([]);
    expect(again.prepare("SELECT name FROM messenger_channels").all()).toEqual([{ name: "Sales" }]);
  });

  it.each([
    ["a second main bot", "INSERT INTO messenger_group_bots (group_id, bot, main) VALUES ('g', 'b2', 1)", /UNIQUE/],
    ["a conversation decided twice", `INSERT INTO messenger_groups (id, channel, conversation, state, ${TIMES}) VALUES ('g2', 'c', 'v', 'pending', 1, 1)`, /UNIQUE/],
    ["an active group with no mode", "UPDATE messenger_groups SET mode = NULL", /CHECK/],
    ["an active group nobody answers for", "UPDATE messenger_groups SET responsible = NULL", /CHECK/],
    ["a mode there is not", "UPDATE messenger_groups SET mode = 'everything'", /CHECK/],
    ["a mark there is not", "UPDATE messenger_group_tools SET mark = 'read'", /CHECK/],
    ["a mark for a bot that is not in the group", "INSERT INTO messenger_group_tools (group_id, bot, connection, mark, reads) VALUES ('g', 'b2', 'crm', 'act', '[]')", /FOREIGN KEY/],
  ])("refuse %s", (_name, sql, why) => {
    expect(() => filled().exec(sql)).toThrow(why);
  });
});

describe("the messengers' tables, schema 10", () => {
  const TABLES = ["messenger_codes", "messenger_links", "messenger_people", "messenger_channels", "person_email_proofs"], REF = "r".repeat(43);
  const atSchema9 = () => {
    const old = openAt();
    old.exec(`${TABLES.map((table) => `DROP TABLE ${table}`).join("; ")}; PRAGMA user_version = 9`);
    old.exec(`INSERT INTO org_layout (node, parent, side, rank, "by", at) VALUES ('unit:ops', 'company', 'left', 0, 'p', 1)`);
    return old;
  };
  const filled = () => {
    const db = openAt();
    db.exec(`
      INSERT INTO people (id, email, name, role, state, created_at, updated_at) VALUES ('p', 'p@acme.test', '', 'member', 'active', 0, 0);
      INSERT INTO messenger_channels (id, kind, name, place, created_by, created_at, updated_at) VALUES ('c', 'simulated', 'Sales', 'company', 'p', 1, 1);
      INSERT INTO messenger_links (id, channel, bot_id, permissions, is_default, created_by, created_at, updated_at) VALUES ('l', 'c', 'b', '[]', 1, 'p', 1, 1);
      INSERT INTO messenger_people (id, space, ref, person_id, how, created_by, created_at) VALUES ('m', 's', '${REF}', 'p', 'code', 'p', 1);
      INSERT INTO messenger_codes (id, kind, person_id, channel, code_ref, created_by, created_at, expires_at) VALUES ('k', 'link', 'p', 'c', '${REF}', 'p', 1, 2);
    `);
    return db;
  };

  it("are added empty to a file at schema 9, which keeps its data", () => {
    atSchema9();
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    for (const table of TABLES) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
    expect(db.prepare("SELECT node FROM org_layout").all()).toEqual([{ node: "unit:ops" }]);
  });

  it("stay at version 9 and say why when the migration fails midway", () => {
    atSchema9().exec("CREATE TABLE messenger_codes (stray TEXT)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 10.*stays at schema 9/);
    const again = new DatabaseSync(join(dir, "identity.db"));
    open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 9 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE name = 'messenger_channels'").all()).toEqual([]);
  });

  it("give a link of a file at schema 18 the column its kind of channel is compared by, empty", () => {
    const old = filled();
    old.exec("DROP INDEX messenger_people_kind; ALTER TABLE messenger_people DROP COLUMN kind_ref; PRAGMA user_version = 18");
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT id, kind_ref FROM messenger_people").all()).toEqual([{ id: "m", kind_ref: null }]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'messenger_people_kind'").all()).toHaveLength(1);
  });

  it("give a channel of a file at schema 19 the columns of who connected it last, empty", () => {
    const old = filled();
    old.exec("ALTER TABLE messenger_channels DROP COLUMN connected_by; ALTER TABLE messenger_channels DROP COLUMN connected_at; PRAGMA user_version = 19");
    const db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT connected_by, connected_at FROM messenger_channels").all()).toEqual([{ connected_by: null, connected_at: null }]);
  });

  it("let a channel's links and codes go with it, and keep whom it linked", () => {
    const db = filled();
    db.exec("DELETE FROM messenger_channels");
    expect(["messenger_links", "messenger_codes", "messenger_people"].map((table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n)).toEqual([0, 0, 1]);
  });

  it("take a time for the quiet conversations of a link, schema 13, from 11 and from 12, and keep the links there were", () => {
    filled().exec("ALTER TABLE messenger_links DROP COLUMN idle_hours; DROP TABLE messenger_group_tools; DROP TABLE messenger_group_bots; DROP TABLE messenger_groups; PRAGMA user_version = 11");
    const from11 = openAt();
    expect(from11.prepare("SELECT id, idle_hours FROM messenger_links").all()).toEqual([{ id: "l", idle_hours: null }]);
    expect(from11.prepare("SELECT count(*) AS n FROM messenger_groups").get()).toEqual({ n: 0 });
    from11.exec("UPDATE messenger_links SET idle_hours = 24");
    expect(openAt().prepare("SELECT idle_hours FROM messenger_links").all(), "opening it again changes nothing").toEqual([{ idle_hours: 24 }]);
    from11.exec("ALTER TABLE messenger_links DROP COLUMN idle_hours; PRAGMA user_version = 12");
    const db = openAt();
    expect(db.prepare("SELECT id, idle_hours FROM messenger_links").all()).toEqual([{ id: "l", idle_hours: null }]);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    for (const hours of [-1, 8_761]) expect(() => db.exec(`UPDATE messenger_links SET idle_hours = ${hours}`)).toThrow(/CHECK/);
  });

  it.each([
    ["a second default of a channel", "INSERT INTO messenger_links (id, channel, bot_id, permissions, is_default, created_by, created_at, updated_at) VALUES ('l2', 'c', 'b2', '[]', 1, 'p', 1, 1)", /UNIQUE/],
    ["a bot linked twice", "INSERT INTO messenger_links (id, channel, bot_id, permissions, created_by, created_at, updated_at) VALUES ('l2', 'c', 'b', '[]', 'p', 1, 1)", /UNIQUE/],
    ["strangers with no mandate", "UPDATE messenger_links SET strangers = 1", /CHECK/],
    ["strangers for the own bot of whoever writes", "INSERT INTO messenger_links (id, channel, permissions, strangers, mandate, mandate_by, created_by, created_at, updated_at) VALUES ('l2', 'c', '[]', 1, '{}', 'p', 'p', 1, 1)", /CHECK/],
    ["one identity of two people", `INSERT INTO messenger_people (id, space, ref, person_id, how, created_by, created_at) VALUES ('m2', 's', '${REF}', 'p', 'hand', 'p', 1)`, /UNIQUE/],
    ["an id where its reference goes", "UPDATE messenger_people SET ref = '5511987654321'", /CHECK/],
    ["a channel under a bot with no owner", "UPDATE messenger_channels SET place = 'bot', place_id = 'b'", /CHECK/],
    ["a code of a channel with no channel", "UPDATE messenger_codes SET channel = NULL", /CHECK/],
  ])("refuse %s", (_name, sql, why) => {
    expect(() => filled().exec(sql)).toThrow(why);
  });
});

describe("what is asked for who is invited, schema 16", () => {
  const TABLES = ["person_arrival_channels", "person_arrivals"];
  const atSchema15 = (more = "") => {
    const old = openAt(), id = activePerson(old, "kept@x.test", "member").id;
    old.exec(`${TABLES.map((table) => `DROP TABLE ${table}`).join("; ")}; PRAGMA user_version = 15; ${more}`);
    return id;
  };

  it("loses nothing of what was there and starts with nobody waited for", () => {
    const id = atSchema15(), db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT email, state FROM people WHERE id = ?").get(id)).toEqual({ email: "kept@x.test", state: "active" });
    for (const table of TABLES) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  });

  it("stays at version 15, whole, and says why when the migration fails midway", () => {
    // The last thing it makes has its name taken.
    atSchema15("CREATE TABLE person_arrival_channels_channel (x)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 16.*stays at schema 15/);
    const again = new DatabaseSync(join(dir, "identity.db")); open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('person_arrivals', 'person_arrival_channels')").all()).toEqual([]);
  });

  it.each([
    ["a role with no group", "INSERT INTO person_arrivals (person_id, role, \"by\", created_at) VALUES ('P', 'member', 'P', 1)"],
    ["a group with no state", "INSERT INTO person_arrivals (person_id, unit_id, role, \"by\", created_at) VALUES ('P', 'u', 'member', 'P', 1)"],
    ["a role nobody knows", "INSERT INTO person_arrivals (person_id, unit_id, role, unit_state, \"by\", created_at) VALUES ('P', 'u', 'boss', 'waits', 'P', 1)"],
  ])("refuses %s", (_name, sql) => {
    const db = openAt(), id = activePerson(db, "p@x.test", "member").id;
    db.exec("INSERT INTO org_units (id, name, created_at, updated_at) VALUES ('u', 'Ops', 0, 0)");
    expect(() => db.exec(sql.replaceAll("'P'", `'${id}'`))).toThrow(/CHECK/);
  });
});

describe("what wakes a bot from a channel, schema 17", () => {
  const TABLES = ["messenger_trigger_groups", "messenger_triggers"];
  const atSchema16 = (more = "") => {
    const old = openAt(), id = activePerson(old, "kept@x.test", "member").id;
    old.exec(`${TABLES.map((table) => `DROP TABLE ${table}`).join("; ")}; PRAGMA user_version = 16; ${more}`);
    return id;
  };
  const CHANNEL = `INSERT INTO messenger_channels (id, kind, name, place, settings, created_by, created_at, updated_at) VALUES ('c', 'simulated', 'Desk', 'company', '{}', 'p', 0, 0);
    INSERT INTO messenger_links (id, channel, bot_id, permissions, created_by, created_at, updated_at) VALUES ('l', 'c', 'b', '[]', 'p', 0, 0);`;

  it("loses nothing of what was there and starts with no trigger", () => {
    const id = atSchema16(CHANNEL), db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT email FROM people WHERE id = ?").get(id)).toEqual({ email: "kept@x.test" });
    expect(db.prepare("SELECT id FROM messenger_links").all()).toEqual([{ id: "l" }]);
    for (const table of TABLES) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  });

  it("stays at version 16, whole, and says why when the migration fails midway", () => {
    // The last thing it makes has its name taken.
    atSchema16("CREATE TABLE messenger_trigger_groups_group (x)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 17.*stays at schema 16/);
    const again = new DatabaseSync(join(dir, "identity.db")); open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 16 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('messenger_triggers', 'messenger_trigger_groups')").all()).toEqual([]);
  });

  it.each([
    ["a kind nobody knows", { kind: "'always'" }, /CHECK/], ["a word with none", { words: "NULL" }, /CHECK/], ["a word with no brake", { per_person: "NULL" }, /CHECK/],
    ["one that falls with words", { kind: "'down'" }, /CHECK/], ["one that is on and paused", { enabled: "1", paused_reason: "'no-author'" }, /CHECK/], ["one of no link", { link_id: "'nowhere'" }, /FOREIGN KEY/],
  ])("refuses %s", (_name, more, why) => {
    const db = openAt(), row = { id: "'t'", link_id: "'l'", kind: "'word'", name: "'n'", words: "'[\"leak\"]'", per_person: "3", per_group: "20", instructions: "'i'", created_by: "'p'", created_at: "0", updated_at: "0", ...more };
    db.exec(CHANNEL);
    expect(() => db.exec(`INSERT INTO messenger_triggers (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`)).toThrow(why);
  });
});

describe("a changed identity and the templates of a channel, schema 18", () => {
  const TABLES = ["messenger_templates", "messenger_renames"];
  const atSchema17 = (more = "") => {
    const old = openAt(), id = activePerson(old, "kept@x.test", "member").id;
    old.exec(`${TABLES.map((table) => `DROP TABLE ${table}`).join("; ")}; PRAGMA user_version = 17; ${more}`);
    return id;
  };
  const CHANNEL = "INSERT INTO messenger_channels (id, kind, name, place, settings, created_by, created_at, updated_at) VALUES ('c', 'simulated', 'Desk', 'company', '{}', 'p', 0, 0)";
  const template = (name: string, more: Record<string, string> = {}) => {
    const row = { channel: "'c'", name: `'${name}'`, language: "'pt_BR'", text_mark: "'m'", category: "'utility'", reminder: "0", by: "'p'", at: "0", ...more };
    return `INSERT INTO messenger_templates (${Object.keys(row).map((key) => `"${key}"`).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
  };

  it("loses nothing of what was there and starts empty", () => {
    const id = atSchema17(CHANNEL), db = openAt();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 21 });
    expect(db.prepare("SELECT email FROM people WHERE id = ?").get(id)).toEqual({ email: "kept@x.test" });
    expect(db.prepare("SELECT id FROM messenger_channels").all()).toEqual([{ id: "c" }]);
    for (const table of TABLES) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  });

  it("stays at version 17, whole, and says why when the migration fails midway", () => {
    atSchema17("CREATE TABLE messenger_templates_reminder (x)");
    expect(() => openIdentityDb(dir)).toThrow(/could not be upgraded to schema 18.*stays at schema 17/);
    const again = new DatabaseSync(join(dir, "identity.db")); open.push(again);
    expect(again.prepare("PRAGMA user_version").get()).toEqual({ user_version: 17 });
    expect(again.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('messenger_templates', 'messenger_renames')").all()).toEqual([]);
  });

  it("has one reminder in each channel at most, and a channel takes its templates with it", () => {
    const db = openAt();
    db.exec(CHANNEL);
    db.exec(template("a", { reminder: "1" }));
    db.exec(template("b"));
    expect(() => db.exec(template("c", { reminder: "1" }))).toThrow(/UNIQUE/);
    expect(() => db.exec(template("a", { reminder: "0" }))).toThrow(/UNIQUE/);
    expect(() => db.exec(template("d", { reminder: "2" }))).toThrow(/CHECK/);
    expect(() => db.exec(template("e", { channel: "'nowhere'" }))).toThrow(/FOREIGN KEY/);
    db.exec("DELETE FROM messenger_channels");
    expect(db.prepare("SELECT count(*) AS n FROM messenger_templates").get()).toEqual({ n: 0 });
  });
});
