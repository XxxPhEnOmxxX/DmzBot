// How what calls a bot in a group becomes turns (spec 2026-12-27-96, sections 5, 7 and 8), from the way in to the hand-over.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import type { Incoming } from "./driver.ts";
import type { Standing } from "./group-intake.ts";
import type { ReadInGroup, ReceivedInGroup } from "./group-rounds.ts";
import { createIntake, type Intake } from "./intake.ts";

type Text = Extract<Incoming, { is: "message" }>;
const GROUP = { id: "g", kind: "group" as const, name: "Site" };
let read: ReadInGroup[], hanging: boolean, unreadable: number, dir: string, store: MessengerDb, intake: Intake, got: ReceivedInGroup[], standing: Standing | null, busy: Set<string>, linked: Record<string, string>, failing: number, pending: string[], endless: string[], count: number, unread: boolean, taken: boolean;

function open() {
  const blocks = createBlocks(store, () => "org/one");
  intake = createIntake({
    store, blocks, service: () => ({ space: "one" }), personOf: (_channel, space, ref) => Object.entries(linked).find(([id]) => store.refOf(space, id) === ref)?.[1] ?? null,
    attends: () => { throw new Error("the way of a direct conversation"); }, brought: () => { throw new Error("no code is read in a group"); }, waitsForYes: () => false, askAgain: () => null, ended: async () => {},
    deliver: async () => { throw new Error("the way of a direct conversation"); }, notice: () => { throw new Error("no notice in a group"); }, log: () => {},
    groups: {
      standing: () => { if (unread) throw new Error("unread"); return standing; }, nameOf: (bot) => ({ orders: "Orders", stock: "Stock" })[bot] ?? null, uses: (_channel, person) => person !== "no-access", taken: () => taken, busy: (_group, bot) => busy.has(bot), pollMs: 5,
      async read(item) { if (hanging) return new Promise<void>(() => {}); if (unreadable > 0) { unreadable -= 1; throw new Error("not now"); } read.push(item); },
      async deliver(item) { if (failing > 0) { failing -= 1; throw new Error("not now"); } got.push(item); },
      pending: (group) => { pending.push(group); }, endless: (group) => { endless.push(group); },
    },
  });
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-rounds-")); store = openMessengers(dir);
  read = []; hanging = false; unreadable = 0; got = []; standing = { is: "active", mode: "called", bots: ["orders", "stock"], readsSince: 1 }; busy = new Set(); linked = { ana: "ana", bia: "bia", out: "no-access" }; failing = 0; pending = []; endless = []; count = 0; unread = false; taken = false;
  open();
});
afterEach(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });

const says = async (from: string, text: string | undefined, more: Partial<Text> = {}) => {
  const id = `m${++count}`;
  await intake.receive("c", { is: "message", id, at: 1_000 + count, conversation: GROUP, from: { id: from, name: from.toUpperCase() }, ...(text === undefined ? {} : { text }), forwarded: false, mentioned: true, ownNumber: false, ...more });
  return id;
};
const left = () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE sealed IS NOT NULL").get()!.n);
const settled = () => vi.waitFor(() => expect(left()).toBe(0));
const turns = () => got.map(({ bot, reach, messages }) => [bot, "person" in reach ? reach.person : "outsider", messages.map(({ text }) => text)]);

describe("what calls a bot in a group", () => {
  it("brings the files of what it answers, unless who sent those is blocked", async () => {
    const photo = { ref: "f1", kind: "image" as const };
    await says("ana", "@bot what is this?", { quoted: { from: { id: "rui", name: "RUI" }, media: [photo] } });
    await settled();
    expect(got[0]!.messages[0]!.quoted).toEqual({ name: "RUI", media: [photo] });
    store.db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES ('c', ?, 'admin', NULL, 1)").run(store.refOf("one", "eve"));
    await says("ana", "@bot and this?", { quoted: { from: { id: "eve" }, media: [photo] } });
    await settled();
    expect(got[1]!.messages[0]!.quoted).toBeUndefined();
  });

  // Asking for no more is between a person and a bot (2026-12-27-97): in a group the words are for who is in it.
  it.each(["parar", "stop"])("is a turn when it says %s, and blocks nobody", async (word) => {
    await says("eve", word);
    await settled();
    expect(got.map(({ messages }) => messages.map(({ text }) => text))).toEqual([[word]]);
    expect([store.db.prepare("SELECT * FROM blocks").all(), store.db.prepare("SELECT * FROM stops").all()]).toEqual([[], []]);
  });

  it("is a turn, with who wrote it told by a number of the group", async () => {
    await says("eve", "@bot what time?");
    await settled();
    expect(got).toMatchObject([{ channel: "c", bot: "orders", reach: { outsider: true }, messages: [{ id: "m1", at: 1_001, member: 1, name: "EVE", linked: false, text: "@bot what time?" }] }]);
    expect(JSON.stringify(got)).not.toContain('"eve"');
  });

  it("waits while the bot works there, and is then one turn for each reach, in the order of the first call", async () => {
    busy.add("orders");
    await says("ana", "one"); await says("eve", "two"); await says("ana", "three"); await says("bia", "four"); await says("zed", "five"); await says("out", "six");
    await new Promise((done) => setTimeout(done, 40));
    expect(got).toEqual([]);
    busy.clear();
    await settled();
    expect(turns()).toEqual([["orders", "ana", ["one", "three"]], ["orders", "outsider", ["two", "five", "six"]], ["orders", "bia", ["four"]]]);
    expect(got[1]!.messages.map(({ linked: is }) => is), "one without access is as anyone from outside").toEqual([false, false, false]);
  });

  it("goes to the bot named first, and to the one whose message it answers, and one bot's work holds no other", async () => {
    busy.add("orders");
    await says("eve", "@bot hello");
    await says("eve", "@bot Stock, how many?");
    await vi.waitFor(() => expect(turns()).toEqual([["stock", "outsider", ["@bot Stock, how many?"]]]));
    const conversation = String(store.db.prepare("SELECT id FROM conversations").get()!.id);
    store.db.prepare("INSERT INTO outbox (id, conversation, purpose, bot, state, sent_ref, created_at, due_at) VALUES ('o', ?, 'reply', 'stock', 'sent', ?, 1, 1)").run(conversation, store.refOf(`message/${conversation}`, "s1"));
    await says("eve", "and tomorrow?", { mentioned: false, replyTo: "s1" });
    await vi.waitFor(() => expect(got).toHaveLength(2));
    expect(got[1]!.bot).toBe("stock");
  });

  it("is read as it was changed, not at all when taken back, and a change of what was read opens nothing", async () => {
    busy.add("orders");
    const first = await says("eve", "at five"), second = await says("eve", "forget it");
    const change = (news: object) => intake.receive("c", { id: `m${++count}`, at: 2_000, conversation: GROUP, from: { id: "eve" }, ...news } as Incoming);
    await change({ is: "edit", of: first, text: "at six" }); await change({ is: "delete", of: second });
    busy.clear();
    await settled();
    expect(turns()).toEqual([["orders", "outsider", ["at six"]]]);
    await change({ is: "edit", of: first, text: "at seven" });
    await settled();
    expect(got).toHaveLength(1);
  });

  it("is let go when the group was stopped, or its bot taken out, before it was read", async () => {
    for (const then of [{ is: "stopped" }, null, { is: "active", mode: "called", bots: [], readsSince: 1 }] as (Standing | null)[]) {
      standing = { is: "active", mode: "called", bots: ["orders"], readsSince: 1 };
      busy.add("orders");
      await says("eve", "hello");
      standing = then;
      busy.clear();
      await settled();
    }
    expect(got).toEqual([]);
  });

  it("is kept, and handed over later, while the standing cannot be read", async () => {
    busy.add("orders");
    await says("eve", "hello");
    unread = true; busy.clear();
    await new Promise((done) => setTimeout(done, 40));
    expect([got.length, left()]).toEqual([0, 1]);
    unread = false;
    await vi.waitFor(() => expect(got).toHaveLength(1), 5_000);
  });

  it("has nothing of who is blocked, neither what they wrote before nor what someone quotes of them", async () => {
    const block = (id: string) => store.db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES ('c', ?, 'admin', NULL, 1)").run(store.refOf("one", id));
    busy.add("orders");
    await says("eve", "hello");
    await says("ana", "see this", { quoted: { from: { id: "eve", name: "EVE" }, text: "the planted line" } });
    await says("ana", "and this", { quoted: { from: { id: "rui", name: "RUI" }, text: "ten" } });
    block("eve"); busy.clear();
    await settled();
    expect(turns()).toEqual([["orders", "ana", ["see this", "and this"]]]);
    expect(got[0]!.messages.map(({ quoted }) => quoted)).toEqual([undefined, { name: "RUI", text: "ten" }]);
    busy.add("orders");
    await says("ana", "again", { quoted: { from: { id: "eve" }, text: "the planted line" } });
    expect(store.db.prepare("SELECT number, sealed FROM inbox WHERE sealed IS NOT NULL").all().map((row) => store.open("incoming", `inbox/${row.number}`, row.sealed as Uint8Array)!.toString("utf8")).join()).not.toContain("the planted line");
  });

  it("opens nothing when there is nothing to read in it", async () => {
    await says("eve", undefined, { unsupported: "sticker" });
    await settled();
    expect(got).toEqual([]);
    await says("eve", undefined, { media: [{ ref: "r", kind: "voice" }] });
    await settled();
    expect(got).toMatchObject([{ messages: [{ media: [{ kind: "voice" }] }] }]);
  });

  it("is handed over again with the same keys when that failed, and after a restart", async () => {
    failing = 1;
    await says("eve", "hello");
    await vi.waitFor(() => expect(got).toHaveLength(1), 5_000);
    busy.add("orders");
    await says("eve", "later");
    intake.close(); busy.clear(); open(); intake.resume();
    await vi.waitFor(() => expect(got).toHaveLength(2));
    expect(got[1]!.messages[0]!.text).toBe("later");
  });

  it("is the same turn again when the server stopped as it was handed over, whatever came meanwhile", async () => {
    failing = 1e9;
    await says("eve", "one");
    await vi.waitFor(() => expect(failing).toBeLessThan(1e9));
    intake.close();
    store.db.exec("UPDATE inbox SET batch = number");
    failing = 0; busy.add("orders"); open();
    await says("eve", "two");
    busy.clear();
    await settled();
    expect(turns()).toEqual([["orders", "outsider", ["one"]], ["orders", "outsider", ["two"]]]);
  });

  it("stops answering one member from outside after ten in a row, tells of it once, and answers the others", async () => {
    for (let n = 0; n < 12; n++) { await says("robot", `n${n}`); await settled(); }
    expect(got).toHaveLength(10);
    expect(endless).toHaveLength(1);
    await says("ana", "still here?"); await settled();
    expect(got).toHaveLength(11);
    for (let n = 0; n < 12; n++) { await says("ana", `a${n}`); await settled(); }
    expect(got, "a person is never one").toHaveLength(23);
  });

  it("does not count one after another what a person who took the line over answers", async () => {
    taken = true;
    for (let n = 0; n < 12; n++) { await says("eve", `n${n}`); await settled(); }
    expect([got.length, endless.length]).toEqual([12, 0]);
  });

  it("is not left waiting when it comes as the last turn ends", async () => {
    for (let n = 0; n < 60; n++) {
      await says("ana", `n${n}`);
      for (let tick = 0; tick < n % 12; tick++) await Promise.resolve();
      if (n % 3 === 0) await new Promise((done) => setImmediate(done));
    }
    await settled();
    expect(got.flatMap(({ messages }) => messages)).toHaveLength(60);
  });

  it("is not in a row when someone else wrote between, even what is not kept", async () => {
    for (let n = 0; n < 12; n++) {
      await says("eve", `n${n}`); await settled();
      if (n === 5) await says("rui", "to nobody", { mentioned: false });
    }
    expect([got.length, endless.length]).toEqual([12, 0]);
  });
});

describe("a group nobody decided on", () => {
  const joined = () => intake.receive("c", { is: "joined", id: `m${++count}`, at: 1, conversation: GROUP, from: { id: "eve" }, bot: true });
  it("is told of when the bot is put in it, or first heard in it, and not at each message", async () => {
    standing = { is: "pending" };
    await says("eve", "hello");
    await says("eve", "hello?");
    expect(pending).toHaveLength(1);
    await joined();
    expect(pending).toHaveLength(2);
    standing = { is: "refused" };
    await joined();
    expect(pending).toHaveLength(2);
  });
});

describe("what a bot that follows a group reads", () => {
  const follows = (size = 3, minutes = 30) => { standing = { is: "active", mode: "follows", bots: ["orders"], readsSince: 1, batch: { size, minutes } }; };
  const chat = (from: string, text: string, more: Partial<Text> = {}) => says(from, text, { mentioned: false, ...more });
  const texts = (list: readonly { text: string }[] = []) => list.map(({ text }) => text);

  it("is read together once there are as many as the batch, and no turn answers anyone", async () => {
    follows();
    await chat("eve", "one"); await chat("ana", "two");
    await new Promise((done) => setTimeout(done, 40));
    expect([read.length, got.length, left()]).toEqual([0, 0, 2]);
    await chat("eve", "three"); await settled();
    expect(read).toMatchObject([{ channel: "c", bot: "orders", messages: [{ text: "one", member: 1, linked: false }, { text: "two", member: 2 }, { text: "three", member: 1 }] }]);
    expect(got).toEqual([]);
  });

  it("is read when the first one has waited its minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      follows(50, 30);
      await chat("eve", "one");
      await vi.advanceTimersByTimeAsync(29 * 60_000);
      expect(read).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(read.map(({ messages }) => texts(messages))).toEqual([["one"]]);
      expect(left()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("goes with whoever calls in the middle of it, and the batch starts empty again", async () => {
    follows();
    await chat("eve", "one"); await chat("bia", "two");
    await says("ana", "@bot and?"); await settled();
    expect([turns(), texts(got[0]!.before), read]).toEqual([[["orders", "ana", ["@bot and?"]]], ["one", "two"], []]);
  });

  it("waits while the bot works there, comes again when it could not be handed over, and is read once", async () => {
    follows(2); busy.add("orders");
    await chat("eve", "one"); await chat("eve", "two");
    await new Promise((done) => setTimeout(done, 40));
    expect(read).toEqual([]);
    unreadable = 1;
    busy.clear();
    await vi.waitFor(() => expect(left()).toBe(0), { timeout: 3_000 });
    expect(read.map(({ messages }) => texts(messages))).toEqual([["one", "two"]]);
    expect(unreadable).toBe(0);
  });

  it("is what was chosen before the server stopped, and nothing twice", async () => {
    follows(2); hanging = true;
    await chat("eve", "one"); await chat("eve", "two");
    await vi.waitFor(() => expect(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE batch IS NOT NULL").get()!.n).toBe(2));
    intake.close(); hanging = false;
    // Also when the batch of the group is another by then.
    follows(50);
    open(); intake.resume(); await settled();
    expect(read.map(({ messages }) => texts(messages))).toEqual([["one", "two"]]);
  });

  it("has nothing of what was taken back or of whoever was blocked, and takes a change as it is", async () => {
    follows(3); busy.add("orders");
    const gone = await chat("eve", "one"), changed = await chat("ana", "two");
    await intake.receive("c", { is: "delete", id: "d1", at: 2_000, conversation: GROUP, from: { id: "eve" }, of: gone, forwarded: false, ownNumber: false } as Incoming);
    await intake.receive("c", { is: "edit", id: "e1", at: 2_001, conversation: GROUP, from: { id: "ana" }, of: changed, text: "two, corrected", forwarded: false, ownNumber: false } as Incoming);
    await chat("zed", "three");
    store.db.prepare("INSERT INTO blocks (channel, ref, why, by, at) VALUES ('c', ?, 'admin', NULL, 1)").run(store.refOf("one", "zed"));
    busy.clear(); await settled();
    expect(read.map(({ messages }) => texts(messages))).toEqual([["two, corrected"]]);
  });

  it("takes what was changed after it was read, as a change", async () => {
    follows(1);
    const first = await chat("eve", "at three"); await settled();
    await intake.receive("c", { is: "edit", id: "e1", at: 3_000, conversation: GROUP, from: { id: "eve" }, of: first, text: "at four", forwarded: false, ownNumber: false } as Incoming);
    await settled();
    expect(read.map(({ messages }) => texts(messages))).toEqual([["at three"], ["at four"]]);
  });

  it("is let go when the bot goes down to answering only who calls", async () => {
    follows();
    await chat("eve", "one");
    standing = { is: "active", mode: "called", bots: ["orders"], readsSince: 1 };
    await says("ana", "@bot hi"); await settled();
    expect([texts(got[0]!.before), read]).toEqual([[], []]);
  });
});
