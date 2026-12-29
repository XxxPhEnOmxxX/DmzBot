// A bot leaves a group, comes back to it, and the group changes its id (spec 2026-12-27-96, sections 1 and 9), from what the
// service tells to what is left in the store.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import type { Incoming } from "./driver.ts";
import type { Standing } from "./group-intake.ts";
import { createGroupCallers } from "./group-callers.ts";
import { numberingOf } from "./group-moves.ts";
import type { ReceivedInGroup } from "./group-rounds.ts";
import { createIntake, type Intake } from "./intake.ts";

type Text = Extract<Incoming, { is: "message" }>;
type State = { is: "pending" | "active" | "stopped" | "refused" | "out"; decided: boolean };
let dir: string, store: MessengerDb, intake: Intake, states: Map<string, State>, told: string[], got: ReceivedInGroup[], busy: boolean, dropped: string[], count: number;

const stateOf = (id: string): State => states.get(id) ?? { is: "pending", decided: false };
const put = (id: string, is: State["is"]) => { states.set(id, { is, decided: true }); };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-moves-")); store = openMessengers(dir);
  states = new Map(); told = []; got = []; busy = false; dropped = []; count = 0;
  intake = createIntake({
    store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one" }), personOf: () => null,
    attends: () => { throw new Error("direct"); }, brought: () => { throw new Error("direct"); }, waitsForYes: () => false, askAgain: () => null, ended: async () => {},
    deliver: async () => { throw new Error("direct"); }, notice: () => { throw new Error("direct"); }, log: () => {}, unwanted: (_group, keys) => { dropped.push(...keys); },
    groups: {
      standing: (id): Standing => { const { is } = stateOf(id); return is === "active" ? { is, mode: "called", bots: ["orders"], readsSince: 1 } : { is }; },
      nameOf: () => "Orders", uses: () => true, busy: () => busy, taken: () => false, pollMs: 5, async deliver(item) { got.push(item); }, endless: () => {},
      pending: (id) => { told.push(`pending ${name(id)}`); }, decided: (id) => stateOf(id).decided, changed: () => { told.push("changed"); },
      back: (id) => { told.push(`back ${name(id)}`); put(id, "pending"); },
      left(id) { told.push(`left ${name(id)} with ${waiting()}`); put(id, "out"); },
      joined(id) { told.push(`taken ${name(id)}`); put(id, "out"); },
    },
  });
});
afterEach(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });

const news = (conversation: string, what: object, id = `n${++count}`) => intake.receive("c", { id, at: 1_000 + count, conversation: { id: conversation, kind: "group" }, from: { id: "eve", name: "Eve" }, ...what } as Incoming);
const says = (conversation: string, text: string, id: string, more: Partial<Text> = {}) => news(conversation, { is: "message", text, forwarded: false, mentioned: true, ownNumber: false, ...more }, id);
const put_in = (conversation: string, title: string) => intake.receive("c", { is: "joined", bot: true, id: `n${++count}`, at: 1, conversation: { id: conversation, kind: "group", name: title }, from: { id: "eve" } });
const idBy = (conversation: string) => store.db.prepare("SELECT conversation AS id FROM group_ids WHERE channel = 'c' AND ref = ?").get(store.refOf("conversation/c", conversation))?.id as string | undefined;
const sealedOf = (id: string) => JSON.parse(store.open("conversation", id, store.db.prepare("SELECT sealed FROM conversations WHERE id = ?").get(id)!.sealed as Uint8Array)!.toString()) as { id: string; name?: string };
const name = (id: string) => sealedOf(id).name ?? sealedOf(id).id;
const waiting = () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE sealed IS NOT NULL").get()!.n);
const groups = () => Number(store.db.prepare("SELECT count(*) AS n FROM conversations").get()!.n);
const active = async (conversation = "old", title = "Site") => { await put_in(conversation, title); const id = idBy(conversation)!; put(id, "active"); told = []; return id; };

describe("the bot is out of a group", () => {
  it("has the door closed first, and what was not read yet forgotten with its files", async () => {
    const id = await active();
    busy = true;
    await says("old", "one", "1"); await says("old", "two", "2");
    await news("old", { is: "left" });
    expect(told).toEqual(["left Site with 2"]);
    expect([waiting(), dropped.length, stateOf(id).is]).toEqual([0, 2, "out"]);
    busy = false;
    await new Promise((done) => setTimeout(done, 30));
    expect(got).toEqual([]);
  });

  it("is nothing by an id the group no longer goes by, nor of a group never heard of", async () => {
    await active();
    await news("old", { is: "moved", to: "new" });
    told = [];
    await news("old", { is: "left" }); await news("elsewhere", { is: "left" });
    expect(told).toEqual([]);
    expect(groups()).toBe(1);
  });

  it("is pending when it is put back, on the same line, and only then", async () => {
    const id = await active();
    await put_in("old", "Site");
    expect([told, stateOf(id).is], "a service says it at each connection").toEqual([[], "active"]);
    await news("old", { is: "left" });
    told = [];
    await put_in("old", "Site");
    expect(told).toEqual(["back Site", "pending Site"]);
    expect(idBy("old")).toBe(id);
  });

  it("stays in silence where it was refused", async () => {
    put(await active(), "refused");
    await put_in("old", "Site");
    expect(told).toEqual([]);
  });
});

describe("a group that goes on as another", () => {
  it("is the same one with what waited, told once, twice or again by the old id", async () => {
    const id = await active();
    busy = true;
    await says("old", "one", "1");
    store.db.prepare("INSERT INTO outbox (id, conversation, purpose, state, created_at, due_at) VALUES ('o', ?, 'reply', 'waiting', 1, 1)").run(id);
    for (let time = 0; time < 2; time++) await news("old", { is: "moved", to: "new" });
    expect([idBy("old"), idBy("new"), groups(), told]).toEqual([id, id, 1, ["changed"]]);
    expect(sealedOf(id)).toEqual({ id: "new", name: "Site" });
    expect(store.db.prepare("SELECT conversation FROM outbox").get()!.conversation).toBe(id);
    await says("new", "two", "7");
    busy = false;
    await vi.waitFor(() => expect(got.flatMap(({ messages }) => messages.map(({ text }) => text))).toEqual(["one", "two"]));
  });

  it("takes in the one its new id already made, that nobody decided on", async () => {
    const id = await active();
    await put_in("new", "Site");
    expect(groups()).toBe(2);
    await news("old", { is: "moved", to: "new" });
    expect([idBy("new"), groups(), stateOf(id).is]).toEqual([id, 1, "active"]);
  });

  it("is not another group that somebody decided on: the old one is out, decided on or not", async () => {
    const id = await active(), other = await active("new", "Finance");
    busy = true;
    await says("old", "one", "1");
    await news("old", { is: "moved", to: "new" });
    expect([waiting(), dropped.length], "nor is what waited there read").toEqual([0, 1]);
    expect([idBy("old"), idBy("new"), told]).toEqual([id, other, ["taken Site"]]);
    expect([stateOf(id).is, stateOf(other).is]).toEqual(["out", "active"]);
    await put_in("third", "Third");
    told = [];
    await news("third", { is: "moved", to: "new" });
    expect([told, idBy("new")]).toEqual([["taken Third"], other]);
  });

  it.each([["decided on", true], ["not decided on", false]])("stays as it is when it is said to go on by an id it had before, %s", async (_how, decided) => {
    if (decided) await active(); else await put_in("old", "Site");
    const id = idBy("old");
    await news("old", { is: "moved", to: "new" });
    told = [];
    await news("new", { is: "moved", to: "old" });
    expect([idBy("old"), idBy("new"), groups(), told, sealedOf(id!).id]).toEqual([id, id, 1, [], "new"]);
  });

  it("is nothing when neither is known", async () => {
    await news("old", { is: "moved", to: "new" });
    expect(groups()).toBe(0);
  });

  it("does not inherit from one of the same name", async () => {
    await active();
    await put_in("another", "Site");
    expect(stateOf(idBy("another")!)).toEqual({ is: "pending", decided: false });
  });

  it("numbers its messages again: what is new is not taken for what came by the old id, and a late repeat of that still is", async () => {
    const id = await active();
    await says("old", "first", "5");
    await vi.waitFor(() => expect(got).toHaveLength(1));
    await news("old", { is: "moved", to: "new" });
    await says("new", "another", "5"); await says("old", "first", "5");
    await vi.waitFor(() => expect(waiting()).toBe(0));
    expect(got.map(({ messages }) => messages[0]!.text)).toEqual(["first", "another"]);
    expect(numberingOf(store, id)).not.toBe(`message/${id}`);
  });

  it("does not take an answer to someone for an answer to what the bot had said by the old id", async () => {
    const id = await active();
    store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, state, sent_ref, created_at, due_at) VALUES ('o', ?, 'reply', 'orders', 'sent', ?, 1, 1)").run(id, store.refOf(numberingOf(store, id), "9"));
    await says("old", "to the bot", "10", { mentioned: false, replyTo: "9" });
    await vi.waitFor(() => expect(got).toHaveLength(1));
    await news("old", { is: "moved", to: "new" });
    await says("new", "to someone", "11", { mentioned: false, replyTo: "9" });
    await new Promise((done) => setTimeout(done, 30));
    expect(got).toHaveLength(1);
  });

  it("takes along what the connection keeps of the group, and leaves behind what an answer there would quote", async () => {
    const id = await active(), refIn = (group: string) => store.refOf("conversation/c", group), callers = createGroupCallers(store), key = "k".repeat(43);
    store.db.prepare("INSERT INTO sessions (channel, kind, ref, conversation, until, sealed) VALUES ('c', ?, ?, ?, NULL, x'00')").run(store.refOf("a", "kind"), store.refOf("a", "one"), refIn("old"));
    callers.keep(key, { conversation: id, reach: { person: "ana" }, quotes: "5" });
    await news("old", { is: "moved", to: "new" });
    expect(store.db.prepare("SELECT conversation FROM sessions").get()!.conversation).toBe(refIn("new"));
    expect(callers.of(key)).toEqual({ conversation: id, reach: { person: "ana" } });
  });

  it("has nothing of before quoted by its number", async () => {
    await active();
    busy = true;
    await says("old", "one", "5");
    await news("old", { is: "moved", to: "new" });
    busy = false;
    await vi.waitFor(() => expect(got).toHaveLength(1));
    expect(got[0]!.messages[0]).not.toHaveProperty("id");
  });
});

it("keeps what the service lets the bot do in a group it knows, by the id it goes by", async () => {
  const id = await active(), reads = () => store.db.prepare("SELECT reads, writes FROM group_reads").all().map((row) => ({ ...row }));
  await news("elsewhere", { is: "group", reads: "all", writes: true });
  expect([reads(), told]).toEqual([[], []]);
  await news("old", { is: "group", reads: "mentioned", writes: false });
  expect([reads(), told]).toEqual([[{ reads: "mentioned", writes: 0 }], ["changed"]]);
  await news("old", { is: "moved", to: "new" });
  await news("old", { is: "group", reads: "all", writes: true });
  expect(reads()).toEqual([{ reads: "mentioned", writes: 0 }]);
  await news("new", { is: "left" });
  expect(reads(), `nothing is known of what it may do in ${name(id)} now`).toEqual([]);
});

describe("whether a connection may keep what is written in a group", () => {
  const keeps = (conversation: string) => intake.keeps("c", conversation);

  it("is only where the group was let in, by whatever id it goes by", async () => {
    expect(keeps("old"), "never heard of").toBe(false);
    await put_in("old", "Site");
    expect(keeps("old"), "waiting for a yes").toBe(false);
    const id = idBy("old")!;
    put(id, "active");
    expect([keeps("old"), intake.keeps("other", "old")]).toEqual([true, false]);
    await news("old", { is: "moved", to: "new" });
    expect([keeps("new"), keeps("old")]).toEqual([true, true]);
    for (const is of ["stopped", "refused", "out"] as const) { put(id, is); expect(keeps("new"), is).toBe(false); }
  });
});
