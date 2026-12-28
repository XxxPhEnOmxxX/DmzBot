import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers, type MessengerDb } from "./db.ts";
import type { SetupField } from "./driver.ts";
import { createVault, FieldError, secretFields, settingFields } from "./secrets.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0).reverse()) end(); });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-vault-")), store = openMessengers(dir);
  ends.push(() => rmSync(dir, { recursive: true, force: true }), store.close);
  return { dir, store, vault: createVault(store) };
}
const rows = ({ db }: MessengerDb, table: string) => db.prepare(`SELECT * FROM ${table}`).all();
const text = (value: Buffer | null) => value?.toString() ?? null;

describe("the secrets of a channel", () => {
  it("are read back by their own channel alone, and never lie in the clear", () => {
    const { dir, store, vault } = fixture();
    vault.replace("one", { token: "777:AAbbCC" });
    vault.secretsOf("one").write("session", Buffer.from([0, 255, 7]));
    expect(text(vault.secretsOf("one").read("token"))).toBe("777:AAbbCC");
    expect(vault.secretsOf("one").read("session")).toEqual(Buffer.from([0, 255, 7]));
    expect(vault.secretsOf("two").read("token")).toBeNull();
    for (const name of readdirSync(dir)) expect(readFileSync(join(dir, name)).includes("777:AAbbCC"), name).toBe(false);
    store.db.exec("UPDATE secrets SET channel = 'two' WHERE name = 'token'");
    expect(() => vault.secretsOf("two").read("token")).toThrow(/token/);
  });

  it("go whole when the credential changes, with the point and the refusal that came with them", () => {
    const { store, vault } = fixture();
    vault.replace("one", { token: "old" });
    vault.replace("two", { token: "other" });
    vault.secretsOf("one").write("session", Buffer.from("s"));
    vault.cursorOf("one").write("42");
    vault.addressOf("one").write("https://chat.test/old_bot");
    vault.refuse("one", "in-use");
    expect([vault.refusalOf("one"), vault.addressOf("one").read(), vault.addressOf("two").read()]).toEqual(["in-use", "https://chat.test/old_bot", null]);
    vault.replace("one", { token: "new" });
    expect(vault.addressOf("one").read()).toBeNull();
    expect(text(vault.secretsOf("one").read("token"))).toBe("new");
    expect(vault.secretsOf("one").read("session")).toBeNull();
    expect(vault.cursorOf("one").read()).toBeNull();
    expect(vault.refusalOf("one")).toBeNull();
    expect(text(vault.secretsOf("two").read("token"))).toBe("other");
    expect(rows(store, "secrets")).toHaveLength(2);
  });

  it("keep what was typed when only the session ends", () => {
    const { vault } = fixture();
    vault.replace("one", { token: "t" });
    vault.secretsOf("one").write("session", Buffer.from("s"));
    vault.cursorOf("one").write("42");
    vault.addressOf("one").write("a");
    vault.endSession("one", ["token"]);
    expect(vault.addressOf("one").read(), "the next to sign in may be another account").toBeNull();
    expect([text(vault.secretsOf("one").read("token")), vault.secretsOf("one").read("session"), vault.cursorOf("one").read()]).toEqual(["t", null, null]);
  });

  it("are all gone with the channel, and with every channel that is no longer there", () => {
    const { store, vault } = fixture();
    for (const channel of ["one", "two", "three"]) {
      vault.replace(channel, { token: "t" });
      vault.cursorOf(channel).write("1");
      vault.refuse(channel, "banned");
    }
    for (const channel of ["one", "three", "only-an-address"]) vault.addressOf(channel).write("a");
    vault.forget("one");
    vault.keepOnly(["three"]);
    for (const table of ["secrets", "cursors", "refusals", "addresses"]) expect(rows(store, table).map(({ channel }) => channel), table).toEqual(["three"]);
  });

  it("remember the point and the last refusal", () => {
    const { vault } = fixture();
    vault.cursorOf("one").write("41");
    vault.cursorOf("one").write("42");
    vault.refuse("one", "banned");
    vault.refuse("one", "signed-out");
    expect([vault.cursorOf("one").read(), vault.refusalOf("one")]).toEqual(["42", "signed-out"]);
    vault.accept("one");
    expect(vault.refusalOf("one")).toBeNull();
  });
});

describe("the session of a channel", () => {
  const entry = (name: string, value = name, more: { conversation?: string; until?: number } = {}) => ({ name, value: Buffer.from(value), ...more });
  const kept = (vault: ReturnType<typeof createVault>, channel: string, ...names: string[]) => Object.fromEntries([...vault.sessionOf(channel).read(names)].map(([name, value]) => [name, value.toString()]));

  it("is read back by name and by kind, by its own channel alone", () => {
    const { vault } = fixture(), one = vault.sessionOf("one");
    one.commit({ write: [entry("session/lia"), entry("session/ben"), entry("session-memory/lia"), { name: "creds/me", value: Buffer.from([0, 255, 7]) }] });
    expect(kept(vault, "one", "session/lia", "session/nobody")).toEqual({ "session/lia": "session/lia" });
    expect(one.read(["creds/me"]).get("creds/me")).toEqual(Buffer.from([0, 255, 7]));
    expect(one.names("session").sort()).toEqual(["session/ben", "session/lia"]);
    expect([one.names("nothing"), vault.sessionOf("two").names("session"), kept(vault, "two", "session/lia")]).toEqual([[], [], {}]);
  });

  it("takes a change whole: what is written, what is written over and what goes", () => {
    const { vault } = fixture(), one = vault.sessionOf("one");
    one.commit({ write: [entry("key/1", "a"), entry("key/2", "b")] });
    one.commit({ write: [entry("key/1", "c"), entry("key/3", "d")], remove: ["key/2", "key/9"] });
    expect(kept(vault, "one", "key/1", "key/2", "key/3")).toEqual({ "key/1": "c", "key/3": "d" });
    one.commit({});
    one.commit({ write: [entry("key/3", "moved")], remove: ["key/3"] });
    expect(kept(vault, "one", "key/3"), "gone and written in one change is written").toEqual({ "key/3": "moved" });
  });

  it("keeps nothing of a change that fails at its last part", () => {
    const { vault } = fixture(), one = vault.sessionOf("one");
    one.commit({ write: [entry("key/1", "a"), entry("key/2", "b")] });
    expect(() => one.commit({ write: [entry("key/1", "z"), entry("no-kind")], remove: ["key/2"] })).toThrow(/kind/);
    expect(() => one.commit({ write: [entry("key/1", "z"), entry("key/3", "c", { until: 1.5 })], remove: ["key/2"] }), "refused by the database itself").toThrow();
    expect(kept(vault, "one", "key/1", "key/2")).toEqual({ "key/1": "a", "key/2": "b" });
    try { one.commit({ write: [entry("lia-5511")] }); } catch (error) { expect(String(error)).not.toContain("5511"); }
  });

  it("holds no name, kind, value or conversation in the clear, and opens in no other row", () => {
    const { dir, store, vault } = fixture(), one = vault.sessionOf("one");
    one.commit({ write: [entry("sender-key/5511912345678", "the-private-key", { conversation: "group-9988" }), entry("sender-key/other")] });
    for (const name of readdirSync(dir)) for (const said of ["5511912345678", "sender-key", "the-private-key", "group-9988"]) expect(readFileSync(join(dir, name)).includes(said), `${said} in ${name}`).toBe(false);
    const [first, second] = rows(store, "sessions");
    store.db.prepare("UPDATE sessions SET sealed = ? WHERE ref = ?").run(first!.sealed!, second!.ref!);
    expect(() => one.names("sender-key")).toThrow(/session/);
  });

  it("lets go of what is past its time, unread from then on and deleted with the next sweep or change", () => {
    let now = 1_000;
    const { store } = fixture(), vault = createVault(store, () => now), one = vault.sessionOf("one");
    one.commit({ write: [entry("sent/1", "a", { until: 2_000 }), entry("sent/2", "b", { until: 3_000 }), entry("sent/3", "c")] });
    now = 1_999;
    expect(one.names("sent")).toHaveLength(3);
    now = 2_000;
    expect([one.names("sent").sort(), kept(vault, "one", "sent/1")]).toEqual([["sent/2", "sent/3"], {}]);
    vault.sweep();
    expect(rows(store, "sessions")).toHaveLength(2);
    now = 3_000;
    vault.sessionOf("two").commit({ write: [entry("key/1")] });
    expect(rows(store, "sessions").map(({ channel }) => channel).sort()).toEqual(["one", "two"]);
    one.commit({ write: [entry("sent/4", "d", { until: 4_000 })] });
    one.commit({ write: [entry("sent/4", "d")] });
    now = 9_000;
    expect(kept(vault, "one", "sent/4"), "written again with no time of its own").toEqual({ "sent/4": "d" });
  });

  it("loses what belongs to a conversation with it, or with its contact, and nothing else", () => {
    const { store, vault } = fixture(), { db, refOf, seal } = store;
    const contact = (channel: string) => {
      db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, 1, 1)").run(`k-${channel}`, channel, refOf("space", channel), seal("contact", "k", "x"));
      db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, last_at) VALUES (?, ?, ?, 'direct', ?, ?, 1)").run(`v-${channel}`, channel, refOf(`conversation/${channel}`, "c1"), `k-${channel}`, seal("conversation", "v", "x"));
      vault.sessionOf(channel).commit({ write: [entry("journal/1", "a", { conversation: "c1" }), entry("journal/2", "b", { conversation: "c2" }), entry("key/1")] });
    };
    contact("one");
    contact("two");
    db.exec("DELETE FROM contacts WHERE channel = 'one'");
    expect(vault.sessionOf("one").names("journal")).toEqual(["journal/2"]);
    expect(vault.sessionOf("one").names("key")).toEqual(["key/1"]);
    expect(vault.sessionOf("two").names("journal")).toHaveLength(2);
  });

  it("goes with a new credential, with the end of the session and with the channel, and stays in the others", () => {
    const { store, vault } = fixture(), all = ["one", "two", "three", "four", "five"];
    for (const channel of all) vault.sessionOf(channel).commit({ write: [entry("creds/me")] });
    vault.replace("one", { token: "t" });
    vault.endSession("two", ["creds/me"]);
    vault.forget("three");
    vault.keepOnly(["one", "two", "three", "five"]);
    expect(rows(store, "sessions").map(({ channel }) => channel)).toEqual(["five"]);
  });

  it("is whole, before or after a change, when the process is killed in the middle of one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-vault-")), at = (file: string) => JSON.stringify(pathToFileURL(join(import.meta.dirname, file)).href);
    ends.push(() => rmSync(dir, { recursive: true, force: true }));
    const names = Array.from({ length: 800 }, (_, index) => `key/${index}`);
    const script = `
      const { openMessengers } = await import(${at("db.ts")}), { createVault } = await import(${at("secrets.ts")});
      const session = createVault(openMessengers(${JSON.stringify(dir)})).sessionOf("one"), names = Array.from({ length: 800 }, (_, index) => "key/" + index);
      const from = Number(session.read(["key/0"]).get("key/0") ?? 0);
      for (let turn = from + 1; ; turn++) { session.commit({ write: names.map((name) => ({ name, value: Buffer.from(String(turn)) })) }); process.stdout.write(turn + "\\n"); }`;
    let last = 0;
    for (const wait of [0, 7, 19, 31]) {
      const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "inherit"] });
      const gone = new Promise((done) => { child.once("exit", done); });
      let said = "";
      await new Promise<void>((done, fail) => { child.stdout.on("data", (part) => { said += String(part); done(); }); child.once("exit", () => fail(new Error("it ended by itself"))); });
      await new Promise((done) => { setTimeout(done, wait); });
      child.kill("SIGKILL");
      await gone;
      const store = openMessengers(dir), values = [...createVault(store).sessionOf("one").read(names).values()].map(String);
      store.close();
      expect(values).toHaveLength(800);
      expect(new Set(values).size, "every row of one change").toBe(1);
      const confirmed = Number(said.trim().split("\n").at(-1));
      expect(Number(values[0]), "what was confirmed is there").toBeGreaterThanOrEqual(confirmed);
      expect(confirmed).toBeGreaterThan(last);
      last = Number(values[0]);
    }
  }, 60_000);
});

describe("what is typed to connect a channel", () => {
  const SETUP: SetupField[] = [{ name: "token", secret: true }, { name: "signing", secret: true }, { name: "note", secret: true, optional: true }, { name: "account", secret: false }];
  const none = () => false, all = () => true;
  const code = (work: () => unknown) => { try { work(); } catch (error) { if (error instanceof FieldError) return `${error.code}: ${error.field}`; throw error; } return "taken"; };

  it("is taken apart: only the secret fields are sealed", () => {
    expect(secretFields(SETUP, { token: "t", signing: "s", account: "12" }, none)).toEqual({ token: "t", signing: "s" });
  });

  it("may be left out when everything needed is kept already", () => {
    expect(secretFields(SETUP, {}, all)).toBeNull();
    expect(secretFields(SETUP, { account: "12" }, all)).toBeNull();
    expect(secretFields([], {}, none)).toBeNull();
    expect(code(() => secretFields(SETUP, {}, none))).toBe("missing: token");
  });

  it("is refused by the name of the field, never by what was typed", () => {
    expect(code(() => secretFields(SETUP, { token: "t" }, all)), "one new half and one old").toBe("missing: signing");
    expect(code(() => secretFields(SETUP, { token: "t", signing: "  " }, none))).toBe("missing: signing");
    expect(code(() => secretFields(SETUP, { token: "t", signing: "s", colour: "red" }, none))).toBe("unknown: colour");
    expect(code(() => secretFields(SETUP, JSON.parse('{"__proto__":"x"}') as Record<string, string>, all))).toBe("unknown: __proto__");
  });
});

describe("the settings of a channel", () => {
  const setup: SetupField[] = [{ name: "token", secret: true }, { name: "region", secret: false }, { name: "note", secret: false, optional: true }];

  it("never take a secret field, keep what nobody typed and lose what was sent blank", () => {
    expect(settingFields(setup, { token: "t-value", region: " south " }, {})).toEqual({ region: "south" });
    expect(settingFields(setup, { note: "" }, { region: "south", note: "old", gone: "x" })).toEqual({ region: "south" });
    expect(settingFields(setup, {}, { region: "south", note: "old" })).toEqual({ region: "south", note: "old" });
  });

  it("are refused by the name of the field that is missing or unknown", () => {
    expect(() => settingFields(setup, { region: " " }, { region: "south" })).toThrow(expect.objectContaining({ code: "missing", field: "region" }));
    expect(() => settingFields(setup, { region: "south", other: "o-value" }, {})).toThrow(expect.objectContaining({ code: "unknown", field: "other" }));
  });
});
