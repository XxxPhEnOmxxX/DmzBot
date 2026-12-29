import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAccounts } from "./accounts.ts";
import { openMessengers } from "./db.ts";
import { createVault } from "./secrets.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0).reverse()) end(); });
const OLD = "5511900000001:lid-1", NEW = "5511900000002:lid-2", REF = "r".repeat(43);

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-accounts-")), store = openMessengers(dir), clock = { now: 1_000 };
  ends.push(() => rmSync(dir, { recursive: true, force: true }), store.close);
  return { dir, store, clock, accounts: createAccounts(store, () => clock.now), vault: createVault(store, () => clock.now) };
}
const rows = ({ db }: ReturnType<typeof openMessengers>) => ["accounts", "reconfirmed"].flatMap((table) => db.prepare(`SELECT channel FROM ${table}`).all().map(({ channel }) => `${table} ${String(channel)}`));

describe("the account a channel is of", () => {
  it("asks nobody anything the first time, nor when it is the same again", () => {
    const { accounts, clock } = fixture(), changed = vi.fn();
    expect(accounts.take("one", OLD, null)).not.toBeNull();
    clock.now += 1;
    expect(accounts.take("one", OLD, changed)).not.toBeNull();
    expect(changed).not.toHaveBeenCalled();
    expect([accounts.waits("one", REF, 500), accounts.before("one", 500), accounts.before("never", 500)]).toEqual([false, false, false]);
  });

  it("is another only when someone asked, and then who was linked before says it again, on that channel alone", () => {
    const { accounts, clock } = fixture(), changed = vi.fn();
    for (const channel of ["one", "two"]) accounts.take(channel, OLD, null);
    clock.now = 2_000;
    expect(accounts.take("one", NEW, null), "nobody asked").toBeNull();
    expect(accounts.waits("one", REF, 1_500)).toBe(false);
    expect(accounts.take("one", NEW, changed)).not.toBeNull();
    expect(changed).toHaveBeenCalledTimes(1);
    expect([accounts.waits("one", REF, 1_500), accounts.waits("one", REF, 2_000), accounts.waits("one", REF, 2_001), accounts.waits("two", REF, 1_500)]).toEqual([true, true, false, false]);
    expect([accounts.before("one", 1_999), accounts.before("one", 2_001), accounts.before("two", 1_999)]).toEqual([true, false, false]);
    accounts.confirm("one", REF);
    expect([accounts.waits("one", REF, 1_500), accounts.waits("one", "s".repeat(43), 1_500)]).toEqual([false, true]);
    clock.now = 3_000;
    accounts.take("one", OLD, changed);
    expect(accounts.waits("one", REF, 1_500), "a yes to one change is not a yes to the next").toBe(true);
  });

  it("does not change when what has to be written of it fails", () => {
    const { accounts, clock } = fixture();
    accounts.take("one", OLD, null)!.write(Buffer.from("paced"));
    clock.now = 2_000;
    expect(() => accounts.take("one", NEW, () => { throw new Error("no audit"); })).toThrow("no audit");
    expect(accounts.waits("one", REF, 1_500)).toBe(false);
    expect(accounts.take("one", OLD, null)!.read()!.toString()).toBe("paced");
  });

  it("has a notebook of its own, which is there again when the account comes back, and never opens in another", () => {
    const { accounts, clock } = fixture(), old = accounts.take("one", OLD, null)!;
    expect(old.read()).toBeNull();
    old.write(Buffer.from("sent 4 today"));
    clock.now = 2_000;
    const other = accounts.take("one", NEW, () => {})!;
    expect(other.read()).toBeNull();
    other.write(Buffer.from("sent 0"));
    expect(() => old.write(Buffer.from("late")), "the connection of the account before").toThrow();
    clock.now = 3_000;
    expect(accounts.take("one", OLD, () => {})!.read()!.toString()).toBe("sent 4 today");
  });

  it("outlives the session, a new credential and a restart, and goes with the channel", () => {
    const { accounts, vault, store } = fixture();
    for (const channel of ["one", "two", "three"]) { accounts.take(channel, OLD, null)!.write(Buffer.from("kept")); accounts.confirm(channel, REF); }
    vault.endSession("one", []);
    vault.replace("one", { token: "t" });
    vault.keepOnly(["one", "two"]);
    expect(rows(store)).toEqual(["accounts one", "accounts two", "reconfirmed one", "reconfirmed two"]);
    expect(createAccounts(store).take("one", OLD, null)!.read()!.toString()).toBe("kept");
    vault.forget("one");
    expect(rows(store)).toEqual(["accounts two", "reconfirmed two"]);
  });

  it("tells a bot of the house by the account of any of the channels, by id or by another id of the same sender", () => {
    const { accounts } = fixture();
    accounts.take("one", OLD, null);
    accounts.take("two", NEW, null);
    expect(accounts.ours(["one", "two"], { id: NEW })).toBe(true);
    expect(accounts.ours(["one", "two"], { id: "outside", aliases: ["other", OLD] })).toBe(true);
    expect(accounts.ours(["one", "two"], { id: "outside", aliases: ["other"] })).toBe(false);
    expect(accounts.ours(["one"], { id: NEW }), "only the channels asked about").toBe(false);
    expect(accounts.ours([], { id: OLD })).toBe(false);
  });

  it("does not take a channel that never said its account for one that cannot be read", () => {
    const { accounts, store } = fixture();
    accounts.take("one", OLD, null);
    expect(accounts.ours(["never", "one"], { id: "outside" })).toBe(false);
    expect(accounts.ours(["never", "one"], { id: OLD })).toBe(true);
    store.db.exec("ALTER TABLE accounts RENAME TO elsewhere");
    expect(accounts.ours(["never", "one"], { id: "outside" })).toBeNull();
    store.db.exec("ALTER TABLE elsewhere RENAME TO accounts");
  });

  it("never lies in the clear", () => {
    const { accounts, dir, store } = fixture();
    accounts.take("one", OLD, null)!.write(Buffer.from("written in the notebook"));
    store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    for (const name of readdirSync(dir)) for (const secret of ["5511900000001", "lid-1", "written in"]) expect(readFileSync(join(dir, name)).includes(secret), `${name} ${secret}`).toBe(false);
  });
});
