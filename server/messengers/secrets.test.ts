import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
