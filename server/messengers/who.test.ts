import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "./db.ts";
import type { Incoming } from "./driver.ts";
import { createWho } from "./who.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const LIA = { id: "5511987654321@hidden", name: "Lia\nMoreira", phone: "+5511987654321" };

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-who-")), store = openMessengers(dir);
  closes.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const who = createWho({ store, spaceOf: () => "one", personOf: () => null });
  const at = (id: string, kind: "group" | "direct" = "group", name?: string): string =>
    who.conversationOf("c", { is: "message", id: "m", at: 5, conversation: { id, kind, ...(name === undefined ? {} : { name }) }, from: LIA, text: "x" } as Incoming);
  const sealedOf = (id: string) => JSON.parse(store.open("conversation", id, store.db.prepare("SELECT sealed FROM conversations WHERE id = ?").get(id)!.sealed as Uint8Array)!.toString()) as object;
  const bytes = () => readdirSync(dir).map((name) => readFileSync(join(dir, name)).toString("latin1")).join();
  return { store, who, at, sealedOf, bytes };
}

it("says when someone wrote, also when a bot had written to them first", () => {
  const { store, at } = fixture(), id = at("v", "direct"), last = () => store.db.prepare("SELECT v.last_at AS talk, k.last_at AS who FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(id);
  store.db.exec("UPDATE contacts SET last_at = NULL; UPDATE conversations SET last_at = NULL");
  expect(at("v", "direct")).toBe(id);
  expect(last()).toEqual({ talk: 5, who: 5 });
});

describe("a group", () => {
  it("is one, by every id that ever pointed to it, and keeps the id it goes by now", () => {
    const { store, at, sealedOf } = fixture(), id = at("group-old", "group", "Sales");
    store.db.prepare("INSERT INTO group_ids (channel, ref, conversation) VALUES ('c', ?, ?)").run(store.refOf("conversation/c", "group-new"), id);
    store.db.prepare("UPDATE conversations SET ref = ?, sealed = ? WHERE id = ?").run(store.refOf("conversation/c", "group-new"), store.seal("conversation", id, JSON.stringify({ id: "group-new", name: "Sales" })), id);
    expect(at("group-new", "group", "Sales team")).toBe(id);
    expect(sealedOf(id)).toEqual({ id: "group-new", name: "Sales team" });
    expect(at("group-old", "group", "Before")).toBe(id);
    expect(sealedOf(id), "a late message by the old id takes nothing back").toEqual({ id: "group-new", name: "Sales team" });
  });

  it("is another for another id, whatever its name, and each is pending", () => {
    const { store, at } = fixture();
    expect(at("group-1", "group", "Sales")).not.toBe(at("group-2", "group", "Sales"));
    expect(store.db.prepare("SELECT pending FROM conversations").all().map(({ pending }) => pending)).toEqual([1, 1]);
    expect(store.db.prepare("SELECT count(*) AS n FROM group_ids").get()!.n).toBe(2);
  });

  it("leaves nothing of itself when its conversation goes", () => {
    const { store, who, at } = fixture(), id = at("group-1");
    who.memberOf(id, LIA, 5);
    who.groupIs(id, { reads: "mentioned", writes: false });
    store.db.prepare("INSERT INTO group_marks (conversation, bot, read_to, thread, opened_at) VALUES (?, 'b', 1, 't', 2)").run(id);
    store.db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
    for (const table of ["group_ids", "group_members", "group_marks", "group_reads"]) expect(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  });
});

describe("a member of a group", () => {
  it("is known again there, by a number and the name they show now, and is nobody known anywhere else", () => {
    const { store, who, at } = fixture(), one = at("group-1"), other = at("group-2");
    at("direct-1", "direct");
    expect(who.memberOf(one, LIA, 5)).toEqual({ label: 1, name: "Lia Moreira" });
    expect(who.memberOf(one, { id: "bo" }, 6)).toEqual({ label: 2, name: null });
    expect(who.memberOf(one, { ...LIA, name: "Lia M." }, 7)).toEqual({ label: 1, name: "Lia M." });
    expect(who.memberOf(other, LIA, 8)).toEqual({ label: 1, name: "Lia Moreira" });
    const refs = [...store.db.prepare("SELECT ref FROM group_members WHERE label = 1").all(), ...store.db.prepare("SELECT ref FROM contacts").all()].map(({ ref }) => ref);
    expect(new Set(refs).size, "two groups and a direct conversation").toBe(3);
    expect(store.db.prepare("SELECT last_at FROM group_members WHERE conversation = ? AND label = 1").get(one)!.last_at).toBe(7);
  });

  it("makes no contact, and neither their id nor their phone is kept, even sealed", () => {
    const { store, who, at, bytes } = fixture(), id = at("group-1");
    who.memberOf(id, LIA, 5);
    expect(store.db.prepare("SELECT count(*) AS n FROM contacts").get()!.n).toBe(0);
    const row = store.db.prepare("SELECT ref, sealed FROM group_members").get()!;
    expect(JSON.parse(store.open("member", `${id}/${String(row.ref)}`, row.sealed as Uint8Array)!.toString())).toEqual({ name: "Lia Moreira" });
    for (const said of ["Lia", "5511987654321", "group-1"]) expect(bytes(), said).not.toContain(said);
  });
});

it("what the service lets the bot do in a group is what it said last, and nothing before it says", () => {
  const { who, at } = fixture(), id = at("group-1");
  expect(who.groupReads(id)).toBeNull();
  who.groupIs(id, { reads: "mentioned", writes: true });
  expect(who.groupReads(id)).toEqual({ reads: "mentioned", writes: true });
  who.groupIs(id, { reads: "all", writes: false });
  expect(who.groupReads(id)).toEqual({ reads: "all", writes: false });
});
