import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { openSender } from "./sender.ts";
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

describe("someone the service names only later", () => {
  const DAY = { id: "day-1", passing: true as const, phone: LIA.phone }, NAMED = { ...LIA, aliases: ["day-1"] };
  function world() {
    const { store, who } = fixture(), { db, refOf } = store;
    const from = (sender: Sender, id: string, at = 5) => who.conversationOf("c", { is: "message", id: "m", at, conversation: { id, kind: "direct" }, from: sender, text: "x" } as Incoming);
    const contacts = () => db.prepare("SELECT ref, first_at, last_at, refused_at FROM contacts ORDER BY ref").all().map((row) => ({ ...row }));
    const contactOf = (conversation: string) => String(db.prepare("SELECT contact FROM conversations WHERE id = ?").get(conversation)!.contact);
    return { store, db, refOf, from, contacts, contactOf, stable: refOf("one", LIA.id), passing: refOf("one", "day-1") };
  }

  it("is one contact, with what they were and what an admin said of them, and the bot that had them still does", () => {
    const { db, from, contacts, contactOf, stable, passing } = world(), before = from(DAY, "phone", 3), was = contactOf(before);
    db.exec(`UPDATE conversations SET owner = 'orders', owner_since = 4; UPDATE contacts SET refused_at = 4;
      INSERT INTO asks (thread, request, conversation, bot, state, at, sealed) VALUES ('t', 'r', '${before}', 'orders', 'open', 4, x'00');
      INSERT INTO blocks (channel, ref, why, by, at) VALUES ('c', '${passing}', 'admin', 'adm', 4);
      INSERT INTO messages_left (channel, ref, sealed, at) VALUES ('c', '${passing}', x'00', 4);
      INSERT INTO left_ignored (channel, ref, at) VALUES ('c', '${passing}', 4);
      INSERT INTO starts (id, channel, link, contact, way, fresh, at) VALUES ('s', 'c', 'l', '${was}', 'own', 1, 4)`);
    const after = from(NAMED, "lid", 6), now = contactOf(after);
    expect(contacts()).toEqual([{ ref: stable, first_at: 3, last_at: 6, refused_at: 4 }]);
    expect(contactOf(before), "what was said before is theirs too").toBe(now);
    expect({ ...db.prepare("SELECT owner, owner_since FROM conversations WHERE id = ?").get(after) }).toEqual({ owner: "orders", owner_since: 4 });
    expect(db.prepare("SELECT conversation FROM asks").get()!.conversation, "what waits for an answer is answered where they write now").toBe(after);
    expect(db.prepare("SELECT contact FROM starts").get()!.contact).toBe(now);
    expect(db.prepare("SELECT ref FROM messages_left").get()!.ref).toBe(stable);
    expect(db.prepare("SELECT ref FROM left_ignored").get()!.ref, "who was ignored stays ignored").toBe(stable);
    expect(db.prepare("SELECT ref FROM blocks WHERE why = 'admin' ORDER BY ref").all().map(({ ref }) => ref)).toContain(stable);
    expect({ ...db.prepare("SELECT ref, contact FROM contact_refs").get() }).toEqual({ ref: passing, contact: now });
    from(NAMED, "lid", 7);
    expect(contacts()).toHaveLength(1);
  });

  it("who was known already stays as they were, with their bot and what waits there", () => {
    const { db, from, contacts, contactOf, stable } = world(), theirs = from(LIA, "lid", 2), who = contactOf(theirs);
    db.exec("UPDATE conversations SET owner = 'sales', owner_since = 2");
    const day = from(DAY, "phone", 3);
    db.exec(`UPDATE conversations SET owner = 'orders', owner_since = 4 WHERE id = '${day}';
      INSERT INTO asks (thread, request, conversation, bot, state, at, sealed) VALUES ('t', 'r', '${theirs}', 'sales', 'open', 4, x'00'), ('u', 'r', '${day}', 'orders', 'open', 4, x'00')`);
    expect(from(NAMED, "lid", 6)).toBe(theirs);
    expect(contacts()).toEqual([expect.objectContaining({ ref: stable, first_at: 2, last_at: 6 })]);
    expect([contactOf(theirs), contactOf(day)]).toEqual([who, who]);
    expect(db.prepare("SELECT owner FROM conversations WHERE id = ?").get(theirs)!.owner).toBe("sales");
    expect(db.prepare("SELECT conversation FROM asks ORDER BY thread").all().map(({ conversation }) => conversation)).toEqual([theirs, day]);
  });

  it("written to by the phone alone again that day, they are nobody known, and join once more", () => {
    const { from, contacts, contactOf } = world();
    from(DAY, "phone", 3);
    const after = from(NAMED, "lid", 4), again = from(DAY, "phone", 5);
    expect(contactOf(again), "Security: a phone never says who").not.toBe(contactOf(after));
    from(NAMED, "lid", 6);
    expect(contactOf(again)).toBe(contactOf(after));
    expect(contacts()).toHaveLength(1);
  });

  it("takes nobody in by an alias of someone known, or of another channel", () => {
    const { from, contacts } = world();
    from({ id: "bo", phone: "+5511900000001" }, "bo", 3);
    from({ ...LIA, aliases: ["bo", "nobody"] }, "lid", 4);
    expect(contacts()).toHaveLength(2);
    from(DAY, "phone", 5);
    from({ id: "day-2", passing: true, aliases: ["day-1"] }, "phone-2", 6);
    expect(contacts(), "nor into someone nobody knows").toHaveLength(4);
  });
});

describe("the name said by who asked for the message", () => {
  function world() {
    const { store, who } = fixture(), had = who.reached("c", { id: "rui", conversation: "rui", phone: "+5511900000000", name: "Rui" });
    const writes = (name?: string) => who.conversationOf("c", { is: "message", id: "m", at: 9, conversation: { id: "rui", kind: "direct" }, from: { id: "rui", ...(name === undefined ? {} : { name }) }, text: "x" } as Incoming);
    const kept = () => { const sender = openSender(store, "contact", had.contact, store.db.prepare("SELECT sealed FROM contacts WHERE id = ?").get(had.contact)!.sealed as Uint8Array)!; return [sender.name, sender.said ?? false]; };
    return { writes, kept };
  }

  it.each([["no name", undefined], ["an empty name", ""], ["a name of nothing shown", " \u200b "]])("stays when the service tells %s", (_, name) => {
    const { writes, kept } = world();
    writes(name);
    expect(kept()).toEqual(["Rui", "order"]);
  });

  it("gives way to the one the service tells, which no message without one takes away as said", () => {
    const { writes, kept } = world();
    writes("Rui Souza");
    expect(kept()).toEqual(["Rui Souza", false]);
    writes();
    expect(kept(), "a name the service told is not one a person said").toEqual([undefined, false]);
  });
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

describe("a contact registered by their phone", () => {
  const PHONE = "+5511955550101", AT = { id: PHONE, conversation: PHONE };
  const all = (store: ReturnType<typeof fixture>["store"], table: string) => store.db.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row }));

  it("is marked as not told of by the service yet, with who registered them, and their phone is found and never written in the clear", () => {
    const { store, who, bytes } = fixture();
    const made = who.register("c", AT, PHONE, "Rui", "adm");
    expect(made.fresh).toBe(true);
    expect(who.contactByPhone("c", PHONE)).toBe(made.contact);
    expect(who.contactByPhone("other", PHONE), "each channel keeps its own").toBeNull();
    expect(all(store, "provisional")).toEqual([{ contact: made.contact, by: "adm", at: expect.any(Number) }]);
    expect(bytes()).not.toContain(PHONE.slice(1));
  });

  it("is registered once", () => {
    const { store, who } = fixture(), first = who.register("c", AT, PHONE, "Rui", "adm");
    expect(who.register("c", AT, PHONE, "Ruy", "other")).toEqual({ contact: first.contact, fresh: false });
    expect(all(store, "contacts")).toHaveLength(1);
    expect(all(store, "provisional")).toEqual([expect.objectContaining({ by: "adm" })]);
  });

  it("is who already wrote with that phone, when there is one, with no mark", () => {
    const { store, who } = fixture();
    who.conversationOf("c", { is: "message", id: "m", at: 5, conversation: { id: "BR.1", kind: "direct" }, from: { id: "BR.1", phone: PHONE }, text: "x" } as Incoming);
    const theirs = String(all(store, "contacts")[0]!.id);
    expect(who.register("c", AT, PHONE, "Rui", "adm")).toEqual({ contact: theirs, fresh: false });
    expect([all(store, "contacts").length, all(store, "provisional").length]).toEqual([1, 0]);
  });
});
