import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { MESSENGERS_DB_FILE, openMessengers, type MessengerDb } from "./db.ts";
import { MESSENGERS_KEY_FILE } from "./seal.ts";

const dirs: string[] = [], opened: MessengerDb[] = [];
const folder = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-messengers-")); dirs.push(dir); return dir; };
const open = (dir: string) => { const one = openMessengers(dir); opened.push(one); return one; };
afterEach(() => {
  for (const one of opened.splice(0)) one.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const file = (dir: string) => join(dir, MESSENGERS_DB_FILE);
const key = (dir: string) => join(dir, MESSENGERS_KEY_FILE);

const VALUES = { id: "5511987654321@hidden", conversation: "group-9988776655", phone: "+5511987654321", name: "Lia Moreira", token: "777:AAbbCCddEEff", text: "the press stopped again", point: "update-424242", address: "https://chat.test/acme_orders_bot", message: "wamid.HBgNNTUx", session: "session/5511912345678.0" };

/** One row in each table, with every test value where it belongs. */
function fill({ db, seal, refOf }: MessengerDb): void {
  const who = refOf("space", VALUES.id), where = refOf("ch_1", VALUES.conversation);
  db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('k1', 'ch_1', ?, ?, 1, 1)").run(who, seal("contact", "k1", JSON.stringify(VALUES)));
  db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, owner, owner_since, last_at) VALUES ('v1', 'ch_1', ?, 'direct', 'k1', ?, 'bot-a', 1, 1)").run(where, seal("conversation", "v1", VALUES.conversation));
  db.prepare("INSERT INTO inbox (conversation, ref, at, received_at, sealed) VALUES ('v1', ?, 1, 1, ?)").run(refOf("message", VALUES.message), seal("incoming", "v1/1", VALUES.text));
  db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, created_at, due_at, sealed) VALUES ('o1', 'v1', 'reply', 'bot-a', 1, 1, ?)").run(seal("outgoing", "o1", VALUES.text));
  db.prepare("INSERT INTO asks (thread, request, conversation, bot, at, sealed) VALUES ('t1', 'r1', 'v1', 'bot-a', 1, ?)").run(seal("ask", "t1/r1", VALUES.text));
  db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES ('ch_1', ?, 'admin', 'p_1', 1)").run(who);
  db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/simulated', ?, 1)").run(who);
  db.prepare("INSERT INTO matters (id, conversation, bot, way, by, sealed, opened_at, spoke_at) VALUES ('m1', 'v1', 'bot-a', 'order', 'p_1', ?, 1, 1)").run(seal("matter", "m1", VALUES.text));
  db.prepare("INSERT INTO starts (id, channel, link, contact, matter, way, by, fresh, at) VALUES ('s1', 'ch_1', 'l1', 'k1', 'm1', 'order', 'p_1', 1, 1)").run();
  db.prepare("INSERT INTO same_texts (link, ref, start, at) VALUES ('l1', ?, 's1', 1)").run(refOf("same-text", VALUES.text));
  db.prepare("INSERT INTO messages_left (channel, ref, sealed, at) VALUES ('ch_1', ?, ?, 1)").run(who, seal("message-left", "ch_1/1", VALUES.text));
  db.prepare("INSERT INTO held_links (link, why, at) VALUES ('l1', 'same-text', 1)").run();
  db.prepare("INSERT INTO secrets (channel, name, sealed) VALUES ('ch_1', 'token', ?)").run(seal("secret", "ch_1/token", VALUES.token));
  db.prepare("INSERT INTO cursors (channel, sealed) VALUES ('ch_1', ?)").run(seal("cursor", "ch_1", VALUES.point));
  db.prepare("INSERT INTO pauses (link, why, at) VALUES ('l1', 'author-inactive', 1)").run();
  db.prepare("INSERT INTO sessions (channel, kind, ref, conversation, until, sealed) VALUES ('ch_1', ?, ?, ?, NULL, ?)").run(refOf("session-kind/ch_1", "session"), refOf("session/ch_1", VALUES.session), where, seal("session", "x", VALUES.session));
  db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, pending, last_at) VALUES ('g1', 'ch_1', ?, 'group', ?, 1, 1)").run(refOf("ch_1", "g"), seal("conversation", "g1", VALUES.conversation));
  db.prepare("INSERT INTO group_ids (channel, ref, conversation) VALUES ('ch_1', ?, 'g1')").run(refOf("ch_1", "g"));
  db.prepare("INSERT INTO group_members (conversation, ref, label, sealed, last_at) VALUES ('g1', ?, 1, ?, 1)").run(refOf("member/g1", VALUES.id), seal("member", "g1/x", VALUES.name));
  db.prepare("INSERT INTO group_marks (conversation, bot, read_to, thread, opened_at) VALUES ('g1', 'bot-a', 1, 't1', 1)").run();
  db.prepare("INSERT INTO group_reads (conversation, reads, writes) VALUES ('g1', 'all', 1)").run();
  db.prepare("INSERT INTO group_notices (channel, at, owed) VALUES ('ch_1', 1, 0)").run();
  db.prepare("INSERT INTO trigger_events (trigger, place, ref, sender, at, received_at, batch, sealed) VALUES ('tr1', 'g1', ?, ?, 1, 1, 'mt_1', ?)").run(refOf("trigger/tr1/g1", VALUES.message), refOf("trigger-sender/g1", VALUES.id), seal("trigger-event", "trigger/1", VALUES.text));
  db.prepare("INSERT INTO trigger_overflow (trigger, place, count, untold) VALUES ('tr1', 'g1', 1, 1)").run();
  db.prepare("INSERT INTO trigger_lines (line, saw, at) VALUES ('line-1', 'route', 1)").run();
  db.prepare("INSERT INTO trigger_outages (channel, why, at) VALUES ('ch_1', 'down', 1)").run();
  db.prepare("INSERT INTO addresses (channel, sealed) VALUES ('ch_1', ?)").run(seal("address", "ch_1", VALUES.address));
}
/** The test values found in the bytes or the name of any file of the folder. */
const inTheClear = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const bytes = readFileSync(join(dir, name));
  return Object.entries(VALUES).filter(([, value]) => bytes.includes(value) || name.includes(value)).map(([what]) => `${what} in ${name}`);
});

describe("the database of the messengers", () => {
  it("is made at the first start, for the server alone, and opens again with what it had", () => {
    const dir = folder(), one = open(dir);
    fill(one);
    if (process.platform !== "win32") for (const name of readdirSync(dir)) expect(statSync(join(dir, name)).mode & 0o777, name).toBe(0o600);
    one.close();
    expect(readdirSync(dir).sort()).toEqual([MESSENGERS_KEY_FILE, MESSENGERS_DB_FILE].sort());
    if (process.platform !== "win32") chmodSync(file(dir), 0o644);
    const again = open(dir), row = again.db.prepare("SELECT sealed FROM contacts WHERE id = 'k1'").get() as { sealed: Uint8Array };
    expect(JSON.parse(again.open("contact", "k1", row.sealed)!.toString())).toEqual(VALUES);
    if (process.platform !== "win32") expect(statSync(file(dir)).mode & 0o777).toBe(0o600);
    const pragma = (name: string) => Object.values(again.db.prepare(`PRAGMA ${name}`).get()!)[0];
    expect(["journal_mode", "secure_delete", "foreign_keys", "synchronous"].map(pragma)).toEqual(["wal", 1, 1, 2]);
  });

  it("holds no id, phone, name, token, text or point in the clear: not in the file, its journal, or a name", () => {
    const dir = folder(), one = open(dir);
    fill(one);
    expect(readdirSync(dir)).toContain(`${MESSENGERS_DB_FILE}-wal`);
    expect(inTheClear(dir)).toEqual([]);
    one.db.exec("DELETE FROM contacts; DELETE FROM secrets");
    expect(inTheClear(dir)).toEqual([]);
    one.close();
    expect(inTheClear(dir)).toEqual([]);
    writeFileSync(join(dir, "plain"), VALUES.name);
    expect(inTheClear(dir)).toEqual(["name in plain"]);
  });

  it("takes neither text where a sealed value goes, nor an id where its reference goes", () => {
    const { db, refOf, seal } = open(folder()), contact = db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('k1', 'ch_1', ?, ?, 1, 1)");
    expect(() => contact.run(VALUES.id, seal("contact", "k1", "x"))).toThrow(/CHECK/);
    expect(() => contact.run(refOf("space", VALUES.id), VALUES.name)).toThrow(/TEXT value in BLOB/);
    contact.run(refOf("space", VALUES.id), seal("contact", "k1", "x"));
  });

  it("does not open a value moved to another row", () => {
    const { seal, open: unseal } = open(folder()), sealed = seal("secret", "ch_1/token", VALUES.token);
    expect(unseal("secret", "ch_2/token", sealed)).toBeNull();
    expect(unseal("secret", "ch_1/token", sealed)?.toString()).toBe(VALUES.token);
  });

  it("takes a message once in its conversation, one open question at a time, and one contact for an id", () => {
    const one = open(folder()), { db, refOf, seal } = one;
    fill(one);
    const message = db.prepare("INSERT INTO inbox (conversation, ref, at, received_at, sealed) VALUES ('v1', ?, 1, 1, ?)");
    expect(() => message.run(refOf("message", VALUES.message), seal("incoming", "x", "x"))).toThrow(/UNIQUE/);
    const ask = db.prepare("INSERT INTO asks (thread, request, conversation, bot, at, sealed, state) VALUES ('t1', ?, 'v1', 'bot-a', 1, ?, ?)"), text = seal("ask", "x", "x");
    ask.run("r2", text, "open");
    expect(() => ask.run("r3", text, "open")).toThrow(/UNIQUE/);
    ask.run("r3", text, "waiting");
    expect(() => db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES ('k2', 'ch_1', ?, ?, 1, 1)").run(refOf("space", VALUES.id), text)).toThrow(/UNIQUE/);
  });

  it("undoes a transaction that fails, whole", () => {
    const one = open(folder());
    expect(() => one.transaction(() => { fill(one); throw new Error("no"); })).toThrow("no");
    expect(one.db.prepare("SELECT count(*) AS n FROM contacts").get()).toEqual({ n: 0 });
    expect(one.transaction(() => { fill(one); return 7; })).toBe(7);
    expect(one.db.prepare("SELECT count(*) AS n FROM contacts").get()).toEqual({ n: 1 });
  });
});

const TRIGGERS = ["trigger_events", "trigger_overflow", "trigger_lines", "trigger_outages", "held", "reminders"], noStartColumn = "ALTER TABLE starts DROP COLUMN left_as;", noTriggers = [...TRIGGERS, "left_settings", "left_ignored"].map((name) => `DROP TABLE ${name};`).join(" ") + noStartColumn;

describe.each([1, 2, 3, 4, 5])("a database of the messengers of version %i", (from) => {
  const tables = (db: DatabaseSync) => db.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all().map((row) => ({ ...row }));
  const LATER = [...TRIGGERS, "contact_phones", "provisional", "group_blocks", "group_leaves", "group_calls", "contact_refs", "starts", "matters", "same_texts", "messages_left", "held_links", "stops", "left_settings", "left_ignored", ...(from < 5 ? ["group_ids", "group_members", "group_marks", "group_reads", "group_notices"] : []), ...(from < 4 ? ["pauses"] : []), ...(from < 3 ? ["sessions", "accounts", "reconfirmed"] : []), ...(from < 2 ? ["addresses"] : [])];
  const all = (db: DatabaseSync) => Object.fromEntries(tables(db).filter(({ type, name }) => type === "table" && !String(name).startsWith("sqlite_") && !LATER.includes(String(name))).map(({ name }) => [name, db.prepare(`SELECT * FROM ${String(name)}`).all().map((row) => ({ ...row }))]));
  const REFUSALS = `DROP TABLE refusals;
    CREATE TABLE refusals (channel TEXT PRIMARY KEY, why TEXT NOT NULL CHECK (why IN ('banned', 'signed-out', 'credentials'${from < 2 ? "" : ", 'in-use'"})), at INTEGER NOT NULL) STRICT;`;
  /** The two tables as they were while everyone in them had written. */
  const everyoneWrote = (db: DatabaseSync) => {
    db.exec("PRAGMA foreign_keys = OFF; ALTER TABLE outbox DROP COLUMN answering; ALTER TABLE outbox DROP COLUMN matter; ALTER TABLE conversations DROP COLUMN passes; ALTER TABLE conversations DROP COLUMN passes_at; ALTER TABLE conversations DROP COLUMN bot_was_leaving;");
    for (const name of ["contacts", "conversations"]) {
      const made = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = ? AND sql IS NOT NULL ORDER BY type = 'table' DESC").all(name).map(({ sql }) => String(sql).replace("last_at INTEGER,", "last_at INTEGER NOT NULL,"));
      db.exec(`CREATE TEMP TABLE was AS SELECT * FROM ${name}; DROP TABLE ${name}; ${made.join(";")}; INSERT INTO ${name} SELECT * FROM was; DROP TABLE was;`);
    }
  };
  /** As that version left it, with one row in each table and a channel turned away. */
  const old = (more = "") => {
    const dir = folder(), one = openMessengers(dir);
    fill(one);
    everyoneWrote(one.db);
    one.db.exec(`${from < 3 ? "DROP TRIGGER sessions_conversation; " : ""}${LATER.map((name) => `DROP TABLE ${name};`).join(" ")} ${from < 3 ? REFUSALS : ""}
      INSERT INTO refusals VALUES ('ch_2', 'banned', 7); INSERT INTO blocks SELECT channel, ref, 'asked', NULL, 5 FROM blocks;
      ${more} PRAGMA user_version = ${from};`);
    const had = all(one.db);
    one.close();
    return { dir, had };
  };

  it("is brought to this one with all it had, takes the new refusals, and is as one made today", () => {
    const { dir, had } = old(), { db } = open(dir);
    const { blocks, outbox, conversations, ...rest } = all(db) as Record<string, Record<string, unknown>[]>;
    expect({ ...rest, outbox: outbox!.map(({ answering, matter, ...row }) => { expect([answering, matter]).toEqual([null, null]); return row; }), conversations: conversations!.map(({ passes, passes_at, bot_was_leaving, ...row }) => { expect([passes, passes_at, bot_was_leaving]).toEqual([0, null, 0]); return row; }) }).toEqual({ ...had, blocks: undefined });
    expect(blocks, "what an admin said stays where it was").toEqual(had.blocks!.filter(({ why }: { why?: unknown }) => why === "admin"));
    const [asked] = db.prepare("SELECT scope, ref, at FROM stops").all();
    expect(asked, "who asked for no more is still not written to there").toEqual({ scope: "channel/ch_1", ref: blocks![0]!.ref, at: 5 });
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(had.refusals).toEqual([{ channel: "ch_2", why: "banned", at: 7 }]);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
    expect(db.prepare("SELECT channel, ref, conversation FROM group_ids").all(), "a group is found by the id it had").toEqual(db.prepare("SELECT channel, ref, id AS conversation FROM conversations WHERE kind = 'group'").all());
    expect(db.prepare("SELECT id, pending FROM conversations WHERE kind = 'group'").all()).toEqual([{ id: "g1", pending: 1 }]);
    db.exec("INSERT INTO refusals VALUES ('ch_3', 'in-use', 8), ('ch_4', 'unpaired', 9)");
    expect(tables(db)).toEqual(tables(open(folder()).db));
    open(dir);
  });

  it("stays whole at that version when it is cut short", () => {
    const { dir, had } = old("CREATE TABLE held_links (in_the_way TEXT);");
    expect(() => openMessengers(dir)).toThrow(/could not be brought to this version.*left as it was/i);
    const db = new DatabaseSync(file(dir));
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: from });
    expect(all(db)).toEqual(had);
    db.close();
  });
});

it("a database of the messengers of version 6 gets the count of how often bots passed a conversation on, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => db.prepare("SELECT id, ref, owner FROM conversations ORDER BY id").all(), had = rows(one.db);
  one.db.exec(`ALTER TABLE conversations DROP COLUMN passes; ALTER TABLE conversations DROP COLUMN passes_at; DROP TABLE contact_refs; DROP TABLE group_calls; DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_leaves; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE group_blocks; ${noTriggers} PRAGMA user_version = 6`);
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(db.prepare("SELECT DISTINCT passes, passes_at FROM conversations").all()).toEqual([{ passes: 0, passes_at: null }]);
  expect(sql(db)).toEqual(sql(open(folder()).db));
});

it("a database of the messengers of version 7 gets the ids a contact was known by before, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => db.prepare("SELECT * FROM contacts ORDER BY id").all(), had = rows(one.db);
  one.db.exec(`DROP TABLE contact_refs; DROP TABLE group_calls; DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_leaves; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE group_blocks; ${noTriggers} PRAGMA user_version = 7`);
  one.close();
  const { db, refOf } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all(), { id, channel } = had[0]!;
  expect(rows(db)).toEqual(had);
  expect(sql(db)).toEqual(sql(open(folder()).db));
  db.prepare("INSERT INTO contact_refs (channel, ref, contact) VALUES (?, ?, ?)").run(channel!, refOf("one", "before"), id!);
  db.prepare("DELETE FROM contacts WHERE id = ?").run(id!);
  expect(db.prepare("SELECT count(*) AS n FROM contact_refs").get()!.n, "they go with the contact").toBe(0);
});

it("a database of the messengers of version 8 gets whose each turn in a group is, and keeps the ids a contact was known by", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const { id, channel } = one.db.prepare("SELECT id, channel FROM contacts ORDER BY id").get()!;
  one.db.prepare("INSERT INTO contact_refs (channel, ref, contact) VALUES (?, ?, ?)").run(channel!, one.refOf("one", "before"), id!);
  const rows = (db: DatabaseSync) => ["contacts", "contact_refs", "conversations"].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()), had = rows(one.db);
  one.db.exec(`DROP TABLE group_calls; DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_leaves; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE group_blocks; ${noTriggers} PRAGMA user_version = 8`);
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(sql(db)).toEqual(sql(open(folder()).db));
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
});

it("a database of the messengers of version 9 gets what wakes a bot from a channel, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => ["contacts", "conversations", "inbox", "outbox", "contact_refs", "group_calls"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), had = rows(one.db);
  one.db.exec(`${noTriggers} DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_leaves; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE group_blocks; PRAGMA user_version = 9`);
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(sql(db)).toEqual(sql(open(folder()).db));
});

it("a database of the messengers of version 10 gets what waits for someone to write again, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => ["contacts", "conversations", "outbox", "trigger_events"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), had = rows(one.db);
  one.db.exec("DROP TABLE held; DROP TABLE reminders; DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_leaves; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE group_blocks; DROP TABLE left_settings; DROP TABLE left_ignored; ALTER TABLE starts DROP COLUMN left_as; PRAGMA user_version = 10");
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(sql(db)).toEqual(sql(open(folder()).db));
});

it("a database of the messengers of version 11 gets the groups still to be left, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => ["contacts", "conversations", "outbox", "held"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), had = rows(one.db);
  one.db.exec("DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_leaves; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE group_blocks; DROP TABLE left_settings; DROP TABLE left_ignored; ALTER TABLE starts DROP COLUMN left_as; PRAGMA user_version = 11");
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
  expect(sql(db)).toEqual(sql(open(folder()).db));
});

it("a database of the messengers of version 12 gets who was registered by hand and their phones, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => ["contacts", "conversations", "outbox", "group_leaves"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), had = rows(one.db);
  one.db.exec(`DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_blocks; ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE left_settings; DROP TABLE left_ignored; ${noStartColumn} PRAGMA user_version = 12`);
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
  expect(sql(db)).toEqual(sql(open(folder()).db));
});

it("the mark of a contact registered by hand and their phone go with the contact", () => {
  const { db } = (() => { const one = open(folder()); fill(one); return one; })();
  const { id, channel } = db.prepare("SELECT id, channel FROM contacts LIMIT 1").get()!;
  db.prepare("INSERT INTO provisional (contact, by, at) VALUES (?, 'ana', 1)").run(id!);
  db.prepare("INSERT INTO contact_phones (channel, ref, contact) VALUES (?, ?, ?)").run(channel!, "r".repeat(43), id!);
  expect(() => db.prepare("INSERT INTO contact_phones (channel, ref, contact) VALUES (?, '+5511955550101', ?)").run(channel!, id!), "never the phone itself").toThrow();
  db.prepare("DELETE FROM contacts WHERE id = ?").run(id!);
  expect([db.prepare("SELECT count(*) AS n FROM provisional").get()!.n, db.prepare("SELECT count(*) AS n FROM contact_phones").get()!.n]).toEqual([0, 0]);
});

it("what is held goes with its row in the queue, and the reminder of a conversation with the conversation", () => {
  const { db, seal } = (() => { const one = open(folder()); fill(one); return one; })();
  db.prepare("INSERT INTO outbox (id, conversation, purpose, created_at, due_at, sealed) VALUES ('o9', 'v1', 'reply', 1, 1, ?)").run(seal("outgoing", "o9", "x"));
  db.exec("INSERT INTO held (out, why, until) VALUES ('o9', 'window', 5); INSERT INTO reminders (conversation, at) VALUES ('v1', 1)");
  expect(() => db.exec("INSERT INTO held (out, why, until) VALUES ('o8', 'window', 5)")).toThrow(/FOREIGN KEY/);
  expect(() => db.exec("UPDATE held SET why = 'later'")).toThrow(/CHECK/);
  db.exec("DELETE FROM outbox WHERE id = 'o9'");
  expect(db.prepare("SELECT count(*) AS n FROM held").get()!.n).toBe(0);
  db.exec("DELETE FROM conversations WHERE id = 'v1'");
  expect(db.prepare("SELECT count(*) AS n FROM reminders").get()!.n).toBe(0);
});

describe("someone who never wrote", () => {
  it("has a contact and a conversation, and what goes with either goes too, except what counts for the limits", () => {
    const one = open(folder()), { db, refOf, seal } = one;
    fill(one);
    db.exec("UPDATE contacts SET last_at = NULL; UPDATE conversations SET last_at = NULL");
    db.prepare("INSERT INTO outbox (id, conversation, purpose, answering, matter, created_at, due_at, sealed) VALUES ('o2', 'v1', 'to-contact', NULL, 'm1', 1, 1, ?)").run(seal("outgoing", "o2", "x"));
    db.exec("DELETE FROM contacts");
    const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n;
    expect(["conversations", "matters", "outbox", "starts", "stops"].map((table) => [table, count(table)])).toEqual([["conversations", 1], ["matters", 0], ["outbox", 0], ["starts", 1], ["stops", 1]]);
    expect(db.prepare("SELECT contact, matter, link FROM starts").get()).toEqual({ contact: null, matter: null, link: "l1" });
    expect(() => db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/simulated', ?, 2)").run(VALUES.phone)).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/simulated', ?, 2)").run(refOf("space", VALUES.id))).toThrow(/UNIQUE/);
  });
});

describe("a database of the messengers that cannot be used", () => {
  /** Opening throws `why`, and both files stay byte for byte as they were. */
  const refused = (dir: string, why: RegExp) => {
    const bytes = () => [file(dir), key(dir)].map((path) => existsSync(path) ? readFileSync(path).toString("base64") : null), before = bytes();
    expect(() => openMessengers(dir)).toThrow(why);
    expect(bytes()).toEqual(before);
  };
  const used = () => { const dir = folder(), one = openMessengers(dir); fill(one); one.close(); return dir; };

  it.each([["not a database", "garbage that is no database, long enough to be read as one"], ["empty", ""]])("is refused with the reason when it is %s, and not started over", (_what, text) => {
    const dir = used();
    writeFileSync(file(dir), text);
    refused(dir, /messengers\.db could not be read \(.+\).*restore it from a backup/i);
  });

  it("is refused when it is of a newer version", () => {
    const dir = used(), db = new DatabaseSync(file(dir));
    db.exec("PRAGMA user_version = 99");
    db.close();
    refused(dir, /newer version of DmzBot \(schema 99/);
  });

  it("is refused without its key, and no new key is made", () => {
    const dir = used();
    rmSync(key(dir));
    refused(dir, /messengers-key.*missing or damaged/);
    expect(existsSync(key(dir))).toBe(false);
    writeFileSync(key(dir), "garbage");
    refused(dir, /messengers-key.*missing or damaged/);
  });

  it("is refused with the key of another server", () => {
    const dir = used();
    copyFileSync(key(used()), key(dir));
    refused(dir, /messengers-key.*not the key/);
  });

  it("keeps a key that is there when only the database is gone, since the links people made depend on it", () => {
    const dir = folder(), one = openMessengers(dir), ref = one.refOf("space", VALUES.id);
    one.close();
    rmSync(file(dir));
    expect(open(dir).refOf("space", VALUES.id)).toBe(ref);
    const damaged = folder();
    writeFileSync(key(damaged), "garbage");
    refused(damaged, /messengers-key.*missing or damaged/);
    expect(existsSync(file(damaged))).toBe(false);
  });

  it("is not made anew beside the journal of one that is gone, which may hold what was not yet in it", () => {
    const dir = folder(), one = openMessengers(dir), wal = `${file(dir)}-wal`;
    fill(one);
    const journal = readFileSync(wal);
    one.close();
    rmSync(file(dir));
    writeFileSync(wal, journal);
    refused(dir, /messengers\.db is gone, but its journal/);
    expect(existsSync(file(dir))).toBe(false);
    expect(readFileSync(wal)).toEqual(journal);
  });

  it("starts whole after a first start that was cut short", () => {
    const dir = folder();
    writeFileSync(`${file(dir)}.new`, "half");
    fill(open(dir));
    expect(readdirSync(dir).filter((name) => name.includes(".new"))).toEqual([]);
  });
});

it("a database of the messengers of version 12 gets where each message of a group went, and keeps the rest", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => ["contacts", "conversations", "outbox", "held"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), had = rows(one.db);
  one.db.exec("ALTER TABLE conversations DROP COLUMN bot_was_leaving; DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE group_blocks; DROP TABLE left_settings; DROP TABLE left_ignored; ALTER TABLE starts DROP COLUMN left_as; PRAGMA user_version = 12");
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
  expect(sql(db)).toEqual(sql(open(folder()).db));
});

it("a database of the messengers of version 13 gets how a start reached someone, empty in the ones it had", () => {
  const dir = folder(), one = openMessengers(dir);
  fill(one);
  const rows = (db: DatabaseSync) => ["contacts", "conversations", "outbox", "held", "group_blocks"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), had = rows(one.db);
  one.db.exec(`DROP TABLE contact_phones; DROP TABLE provisional; DROP TABLE left_settings; DROP TABLE left_ignored; ${noStartColumn} PRAGMA user_version = 13`);
  one.close();
  const { db } = open(dir), sql = (from: DatabaseSync) => from.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all();
  expect(rows(db)).toEqual(had);
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 15 });
  expect(sql(db)).toEqual(sql(open(folder()).db));
  expect(db.prepare("SELECT DISTINCT left_as FROM starts").all()).toEqual([{ left_as: null }]);
});

it.each(["free", "template", "none", null])("a start says %s of how it reached them, and nothing else", (value) => {
  const one = open(folder());
  fill(one);
  one.db.prepare("UPDATE starts SET left_as = ?").run(value);
  expect(() => one.db.exec("UPDATE starts SET left_as = 'other'")).toThrow(/CHECK/);
});
