import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Attend } from "./attend.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { createIntake, type IntakeDeps, type Received } from "./intake.ts";
import type { Brought } from "./invites.ts";
import { goBy, stillClock } from "./testing/clock.ts";

const LIA: Sender = { id: "id-lia", name: "Lia" }, EVE: Sender = { id: "id-eve", name: "Eve", phone: "+5511987654321" };
const SECOND = 1_000, MINUTE = 60_000, DAY = 86_400_000;

const ends: (() => void)[] = [];
beforeEach(() => { stillClock(1_800_000_000_000); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

let ids = 0;
type Text = Extract<Incoming, { is: "message" }>;
const message = (text: string, more: Partial<Text> = {}): Text => {
  const from = more.from ?? LIA;
  return { is: "message", id: `m${++ids}`, at: Date.now(), conversation: { id: `v-${from.id}`, kind: "direct" }, from, text, forwarded: false, mentioned: false, ownNumber: false, ...more };
};
const after = (of: Text, what: { is: "edit"; text: string } | { is: "delete" }): Incoming => ({ id: `n${++ids}`, at: Date.now(), conversation: of.conversation, from: of.from, of: of.id, ...what });

function fixture(more: Partial<IntakeDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-intake-"));
  let store = openMessengers(dir);
  const delivered: Received[] = [], notices: [string, string][] = [], logged: string[] = [];
  const attends = vi.fn((_conversation: { channel: string; owner: string | null }, person: string | null, _text: string): Attend => person ? { bot: "orders", link: "l1", by: "default", as: "person" } : { refuse: "strangers" });
  const persons: Record<string, string> = { "id-lia": "p_lia" };
  const make = () => createIntake({
    store, blocks: createBlocks(store, () => "org/one"), service: () => ({ space: "one" }), attends, brought: () => null, waitsForYes: () => false, ended: async () => {},
    askAgain: () => null,
    personOf: (_channel, _space, ref) => { const found = Object.keys(persons).find((id) => store.refOf("one", id) === ref); return found ? persons[found]! : null; },
    deliver: async (item) => { delivered.push(item); }, notice: (conversation, what) => { notices.push([conversation, what]); }, log: (line) => { logged.push(line); }, ...more,
  });
  let intake = make();
  ends.push(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    delivered, notices, logged, attends, persons, dir, get store() { return store; },
    receive: (one: Incoming, missed = false, channel = "c") => intake.receive(channel, one, { missed }),
    /** The process stops here, and another starts over the same files. */
    restart() { intake.close(); store.close(); store = openMessengers(dir); intake = make(); intake.resume(); },
    texts: () => delivered.map((item) => item.messages.map(({ text }) => text).join("+")),
    settle: goBy,
    waiting: () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE sealed IS NOT NULL").get()!.n),
  };
}

describe("a message that ends up nobody's", () => {
  it("is said, for what was fetched for it to go: taken back while it waited, or with nobody left to answer", async () => {
    const unwanted = vi.fn(), full = fixture({ unwanted, deliver: async () => { throw new Error("paused"); } }), one = message("a file");
    await full.receive(one);
    await full.settle();
    expect(unwanted).not.toHaveBeenCalled();
    await full.receive(after(one, { is: "delete" }));
    await full.settle(MINUTE);
    const key = full.store.refOf(`message/${full.store.db.prepare("SELECT id FROM conversations").get()!.id}`, one.id);
    expect(unwanted.mock.calls).toEqual([[expect.any(String), [key]]]);
    const two = message("another");
    await full.receive(two);
    await full.settle();
    delete full.persons["id-lia"];
    await full.settle(5 * MINUTE);
    expect(unwanted).toHaveBeenCalledTimes(2);
    expect(full.waiting()).toBe(0);
  });
});

describe("what is received", () => {
  it("is delivered to who answers, in the name of who wrote, and then its content is gone", async () => {
    const { receive, settle, delivered, waiting, dir, store } = fixture(), one = message("the press stopped", { id: "id-of-the-message", replyTo: "m0", media: [{ ref: "f1", kind: "image" }] });
    await receive(one);
    await settle();
    expect(delivered).toEqual([{
      channel: "c", conversation: expect.any(String), who: { person: "p_lia" }, name: "Lia", bot: "orders", link: "l1", by: "default", changes: [],
      messages: [{ key: expect.stringMatching(/^[\w-]{43}$/), at: one.at, text: "the press stopped", media: [{ ref: "f1", kind: "image" }], replyTo: expect.stringMatching(/^[\w-]{43}$/), forwarded: false, missed: false }],
    }]);
    expect(waiting()).toBe(0);
    store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const bytes = readFileSync(join(dir, "messengers.db")).toString("latin1");
    for (const secret of ["the press", "id-lia", one.id, "Lia"]) expect(bytes.includes(secret), secret).toBe(false);
  });

  it("from many at once is given one conversation at a time, with room between for whatever else the server does, and none waits for another's end", async () => {
    const order: string[] = [], never = new Promise<void>(() => {});
    const box = fixture({ deliver: async ({ messages }) => { order.push(messages[0]!.text!); setImmediate(() => { order.push("else"); }); await never; } });
    for (const id of ["id-lia", "id-rui", "id-eva"]) { box.persons[id] = `p-${id}`; await box.receive(message(id, { from: { id } })); }
    await box.settle();
    expect(order).toEqual(["id-lia", "else", "id-rui", "else", "id-eva", "else"]);
  });

  it("is refused to the connection when it could not be stored", async () => {
    const { receive, store, settle, delivered } = fixture();
    store.db.exec("ALTER TABLE inbox RENAME TO away");
    await expect(receive(message("hi"))).rejects.toThrow();
    store.db.exec("ALTER TABLE away RENAME TO inbox");
    await settle();
    expect(delivered).toEqual([]);
  });

  it("is taken once, after a restart and for thirty days too, and the same id in another conversation is another message", async () => {
    const { receive, settle, texts, restart } = fixture(), one = message("once");
    await receive(one);
    await receive(one);
    await settle();
    restart();
    await receive(one);
    await receive({ ...message("other", { from: EVE }), id: one.id });
    await settle();
    expect(texts()).toEqual(["once"]);
    await settle(30 * DAY - MINUTE);
    await receive(one);
    await settle();
    expect(texts()).toEqual(["once"]);
    await settle(2 * MINUTE);
    restart();
    await receive(one);
    await settle();
    expect(texts(), "forgotten by then").toEqual(["once", "once"]);
  });

  it("forgets the ids after thirty days, and never what still waits", async () => {
    const box = fixture({ deliver: () => new Promise(() => {}) });
    await box.receive(message("stuck"));
    await box.receive(message("no", { from: EVE }));
    await box.settle();
    vi.setSystemTime(Date.now() + 31 * DAY);
    box.restart();
    expect(box.store.db.prepare("SELECT count(*) AS n FROM inbox").get()!.n).toBe(1);
    expect(box.waiting()).toBe(1);
  });

  it("is delivered once when the server stops after storing it, and as the same batch when it stops while delivering", async () => {
    let stuck = true;
    const seen: Received[] = [], box = fixture({ deliver: (item) => { seen.push(item); return stuck ? new Promise(() => {}) : Promise.resolve(); } });
    await box.receive(message("a"), true);
    await box.receive(message("b"), true);
    await box.settle(5 * SECOND);
    await box.receive(message("c"), true);
    stuck = false;
    box.restart();
    await box.settle(5 * SECOND);
    expect(seen.map((item) => item.messages.map(({ text }) => text))).toEqual([["a", "b"], ["a", "b"], ["c"]]);
    expect(seen[1]!.messages.map(({ key }) => key)).toEqual(seen[0]!.messages.map(({ key }) => key));
    expect(box.waiting()).toBe(0);
  });
});

describe("the order", () => {
  it("is kept in one conversation, and one that is stuck holds no other", async () => {
    const open: (() => void)[] = [], started: string[] = [];
    const box = fixture({ deliver: (item) => { started.push(item.messages[0]!.text!); return item.who && "person" in item.who && item.who.person === "p_lia" ? new Promise<void>((resolve) => { open.push(resolve); }) : Promise.resolve(); } });
    box.persons["id-eve"] = "p_eve";
    for (const text of ["l1", "l2"]) await box.receive(message(text));
    for (const text of ["e1", "e2"]) await box.receive(message(text, { from: EVE }));
    await box.settle();
    expect(started).toEqual(["l1", "e1", "e2"]);
    open.shift()!();
    await box.settle();
    expect(started).toEqual(["l1", "e1", "e2", "l2"]);
  });

  it("waits longer each time a delivery fails, says so without the content, and loses nothing", async () => {
    let failing = true;
    const tries: number[] = [], box = fixture({ deliver: async () => { tries.push(Date.now()); if (failing) throw new Error("no room for secret-text"); } });
    await box.receive(message("secret-text"));
    for (let second = 0; second < 7; second++) await box.settle(SECOND);
    expect(tries.map((at) => at - tries[0]!)).toEqual([0, 1_000, 3_000, 7_000]);
    failing = false;
    await box.settle(8 * SECOND);
    expect(tries).toHaveLength(5);
    expect(box.waiting()).toBe(0);
    expect(box.logged).toHaveLength(4);
    expect(box.logged.join()).not.toContain("secret-text");
  });
});

describe("several messages in one delivery", () => {
  it("are those of an album", async () => {
    const box = fixture();
    await box.receive(message("one", { album: "A" }));
    await box.settle(SECOND);
    await box.receive(message("two", { album: "A" }));
    await box.receive(message("apart"));
    await box.settle(5 * SECOND);
    expect(box.texts()).toEqual(["one+two", "apart"]);
  });

  it("are files sent together that say nothing of it, until something else comes or they stop (2027-01-01-21)", async () => {
    const box = fixture(), loose = (text: string, more: Partial<Text> = {}) => message(text, { joins: true, ...more });
    await box.receive(loose("one"));
    await box.settle(SECOND);
    expect(box.texts()).toEqual([]);
    await box.receive(loose("two"));
    await box.receive(message("marked", { album: "A" }));
    await box.settle(5 * SECOND);
    expect(box.texts()).toEqual(["one+two+marked"]);
    await box.receive(loose("three"));
    await box.receive(message("words"));
    await box.settle(5 * SECOND);
    expect(box.texts().slice(1)).toEqual(["three", "words"]);
    await box.receive(loose("alone"));
    await box.settle(1_499);
    expect(box.texts()).toHaveLength(3);
    await box.settle(1);
    expect(box.texts().at(-1)).toBe("alone");
    box.persons["id-eve"] = "p_eve";
    await box.receive(loose("hers"));
    await box.receive(loose("another's", { from: EVE }));
    await box.receive(loose("hers too"));
    await box.settle(5 * SECOND);
    expect(box.texts().slice(4).sort()).toEqual(["another's", "hers+hers too"]);
  });

  it("are those that came while the channel was away, each with its own time", async () => {
    const box = fixture(), first = message("one", { at: 1 }), second = message("two", { at: 2 });
    await box.receive(first, true);
    await box.receive(second, true);
    await box.receive(message("now"));
    await box.settle(5 * SECOND);
    expect(box.texts()).toEqual(["one+two", "now"]);
    expect(box.delivered[0]!.messages.map(({ at, missed }) => [at, missed])).toEqual([[1, true], [2, true]]);
  });

  it("are those past the twentieth of a minute, and none is lost", async () => {
    const box = fixture();
    for (let n = 1; n <= 25; n++) await box.receive(message(`t${n}`));
    await box.settle();
    await box.settle(MINUTE - SECOND);
    expect(box.texts()).toEqual(Array.from({ length: 20 }, (_, n) => `t${n + 1}`));
    await box.settle(2 * SECOND);
    expect(box.texts().slice(20)).toEqual(["t21+t22+t23+t24+t25"]);
    await box.receive(message("later"));
    await box.settle();
    expect(box.texts().at(-1)).toBe("later");
  });
});

describe("a message changed or taken back", () => {
  it("before it is delivered goes changed, or does not go", async () => {
    const box = fixture(), one = message("wrong", { album: "A" }), two = message("never", { album: "A" });
    await box.receive(one);
    await box.receive(two);
    await box.receive(after(one, { is: "edit", text: "less wrong" }));
    await box.receive(after(one, { is: "edit", text: "right" }));
    await box.receive(after(two, { is: "delete" }));
    await box.settle(5 * SECOND);
    expect(box.texts()).toEqual(["right"]);
    expect(box.delivered[0]!.changes).toEqual([]);
    const alone = message("alone", { album: "B" });
    await box.receive(alone);
    await box.receive(after(alone, { is: "delete" }));
    await box.settle(5 * SECOND);
    expect(box.delivered).toHaveLength(1);
    expect(box.waiting()).toBe(0);
  });

  it("after that is told apart, for the conversation to show", async () => {
    const box = fixture(), one = message("said");
    await box.receive(one);
    await box.settle();
    box.attends.mockReturnValue({ bot: "orders", link: "l1", by: "owner", as: "person" });
    await box.receive(after(one, { is: "edit", text: "meant" }));
    await box.receive(after(one, { is: "delete" }));
    await box.settle();
    const key = box.delivered[0]!.messages[0]!.key;
    expect(box.delivered.slice(1).map(({ messages, changes }) => [messages, changes])).toEqual([[[], [{ of: key, text: "meant" }]], [[], [{ of: key, text: null }]]]);
  });

  it("after that is not told to a bot that never had it", async () => {
    const box = fixture(), one = message("said");
    await box.receive(one);
    await box.settle();
    box.attends.mockReturnValue({ bot: "press", link: "l2", by: "default", as: "person" });
    await box.receive(after(one, { is: "edit", text: "meant" }));
    await box.settle();
    expect(box.delivered).toHaveLength(1);
    expect(box.waiting()).toBe(0);
  });

  it("while a delivery keeps failing still counts as before", async () => {
    let failing = true;
    const got: Received[] = [], box = fixture({ deliver: async (item) => { if (failing) throw new Error("busy"); got.push(item); } }), one = message("wrong");
    await box.receive(one);
    await box.settle();
    await box.receive(after(one, { is: "edit", text: "right" }));
    failing = false;
    await box.settle(2 * SECOND);
    expect(got.map(({ messages }) => messages.map(({ text }) => text))).toEqual([["right"]]);
  });
});

describe("who answers", () => {
  it("is told the sender's name with nothing in it that turns the text around", async () => {
    const box = fixture();
    await box.receive(message("hi", { from: { id: LIA.id, name: "Lia\n\u202eadmin" } }));
    await box.settle();
    expect(box.delivered[0]!.name).toBe("Lia admin");
  });

  it("has the conversation from then on, and is asked for it at each message", async () => {
    const box = fixture();
    await box.receive(message("one"));
    await box.settle();
    await box.receive(message("two"));
    await box.settle();
    const id = String(box.store.db.prepare("SELECT id FROM conversations").get()!.id);
    expect(box.attends.mock.calls).toEqual([[{ channel: "c", owner: null, id }, "p_lia", "one"], [{ channel: "c", owner: "orders", id }, "p_lia", "two"]]);
    expect({ ...box.store.db.prepare("SELECT owner, owner_since AS since FROM conversations").get() }).toEqual({ owner: "orders", since: Date.now() });
  });

  it("sees a person disabled since as unknown, at that very message", async () => {
    const box = fixture();
    delete box.persons["id-lia"];
    await box.receive(message("hi"));
    await box.settle();
    expect(box.attends.mock.calls[0]![1]).toBeNull();
    expect(box.delivered).toEqual([]);
  });

  it("takes a person without the bot as a contact", async () => {
    const box = fixture({ attends: () => ({ bot: "orders", link: "l1", by: "default", as: "contact" }) });
    await box.receive(message("hi"));
    await box.settle();
    expect(box.delivered[0]!.who).toEqual({ contact: box.store.db.prepare("SELECT id FROM contacts").get()!.id });
  });

  it("when nobody does, is said once a day, and nothing is kept of what was written", async () => {
    const box = fixture();
    for (let n = 0; n < 3; n++) await box.receive(message("let me in", { from: EVE }));
    await box.settle();
    expect(box.notices).toEqual([[expect.any(String), "refused"]]);
    expect(box.waiting()).toBe(0);
    await box.settle(DAY - MINUTE);
    await box.receive(message("again", { from: EVE }));
    await box.settle();
    expect(box.notices).toHaveLength(1);
    await box.settle(MINUTE);
    await box.receive(message("again", { from: EVE }));
    await box.settle();
    expect(box.notices).toHaveLength(2);
    expect(box.delivered).toEqual([]);
  });
});

describe("a message of a kind that nobody here reads", () => {
  const sticker = (more: Partial<Text> = {}): Text => { const { text: _none, ...one } = message("", more); return { ...one, unsupported: "sticker" }; };

  it("gets one fixed notice and no turn, and what was written with it or beside it goes on", async () => {
    const box = fixture();
    await box.receive(sticker());
    await box.settle();
    expect([box.notices.map(([, what]) => what), box.delivered, box.waiting()]).toEqual([["unsupported"], [], 0]);
    await box.receive({ ...sticker(), text: "look at this" });
    await box.receive({ ...sticker(), media: [{ ref: "f", kind: "image" }] });
    await box.settle();
    expect(box.delivered.map(({ messages }) => messages.map(({ text, media }) => text ?? media!.length))).toEqual([["look at this"], [1]]);
    await box.receive(message("before"), true);
    await box.receive(sticker(), true);
    await box.settle(MINUTE);
    expect(box.delivered.at(-1)!.messages.map(({ text }) => text)).toEqual(["before"]);
    expect(box.notices.map(([, what]) => what)).toEqual(["unsupported", "unsupported"]);
  });

  it("hides neither a choice tapped with it nor a change that came beside it", async () => {
    const box = fixture(), one = message("wrong");
    await box.receive({ ...sticker(), choice: "Yes" });
    await box.settle();
    expect(box.delivered.map(({ messages }) => messages.map(({ choice }) => choice))).toEqual([["Yes"]]);
    await box.receive(one);
    await box.settle();
    box.attends.mockReturnValue({ bot: "orders", link: "l1", by: "owner", as: "person" });
    await box.receive(after(one, { is: "edit", text: "right" }), true);
    await box.receive(sticker(), true);
    await box.settle(MINUTE);
    expect(box.delivered.at(-1)).toMatchObject({ messages: [], changes: [{ text: "right" }] });
    expect(box.notices.map(([, what]) => what)).toEqual(["unsupported"]);
  });

  it("from someone unknown gets only the refusal, once a day", async () => {
    const box = fixture();
    for (let n = 0; n < 3; n++) await box.receive(sticker({ from: EVE }));
    await box.settle();
    expect(box.notices.map(([, what]) => what)).toEqual(["refused"]);
  });

  it("does not get a notice for each when they come in a flood", async () => {
    const box = fixture();
    for (let n = 0; n < 60; n++) await box.receive(sticker());
    await box.settle();
    expect(box.notices).toHaveLength(20);
    await box.settle(2 * MINUTE);
    expect(box.notices).toHaveLength(21);
  });
});

describe("a code or an invitation", () => {
  const LINKED: Brought = { is: "linked", person: "p_eve", bot: null, ref: "r" };

  it("is taken before anyone answers, and never reaches a bot", async () => {
    const answers: Record<string, Brought> = { "123456": { is: "offered" }, token: LINKED, late: { is: "limit" }, his: { is: "taken" } };
    const box = fixture({ brought: (_channel, _sender, { text }) => answers[text!] ?? null });
    for (const text of ["123456", "token", "late", "his"]) await box.receive(message(text, { from: EVE }));
    await box.settle();
    expect(box.notices.map(([, what]) => what)).toEqual(["offered", "linked", "limit", "taken"]);
    expect(box.attends).not.toHaveBeenCalled();
    expect(box.waiting()).toBe(0);
  });

  it("opened and not confirmed gets one fixed notice and no turn, not even where strangers are answered", async () => {
    let waits = true;
    const attends = vi.fn((): Attend => ({ bot: "orders", link: "l1", by: "default", as: "contact" }));
    const box = fixture({ attends, brought: (_channel, _sender, { text }) => (text === "token" ? { is: "invited" } : null), waitsForYes: (_channel, sender) => waits && sender.id === EVE.id });
    for (const text of ["token", "hello?", "anyone?"]) await box.receive(message(text, { from: EVE }));
    await box.settle();
    expect(box.notices.map(([, what]) => what)).toEqual(["invited"]);
    expect([attends.mock.calls.length, box.delivered, box.waiting()]).toEqual([0, [], 0]);
    await box.settle(DAY);
    await box.receive(message("still?", { from: EVE }));
    await box.settle();
    expect(box.notices.map(([, what]) => what)).toEqual(["invited", "invited"]);
    waits = false;
    await box.receive(message("now", { from: EVE }));
    await box.settle();
    expect(box.texts()).toEqual(["now"]);
  });

  it("over the limit is an ordinary message from who is already linked", async () => {
    const box = fixture({ brought: () => ({ is: "limit" }) });
    await box.receive(message("482913"));
    await box.settle();
    expect(box.texts()).toEqual(["482913"]);
    expect(box.notices).toEqual([]);
  });
});

describe("what wakes no bot", () => {
  it("is a group: it waits for a decision, with nothing kept but its sealed id and name", async () => {
    const box = fixture(), group = { id: "g-1", kind: "group" as const, name: "Night shift" };
    await box.receive({ is: "joined", bot: true, id: "j1", at: 1, conversation: group, from: LIA });
    await box.receive(message("hello all", { conversation: group }));
    await box.receive(message("hello again", { conversation: { ...group, name: "Day shift" } }));
    await box.settle(MINUTE);
    expect(box.delivered).toEqual([]);
    const rows = box.store.db.prepare("SELECT id, kind, contact, pending, sealed FROM conversations").all();
    expect(rows).toMatchObject([{ kind: "group", contact: null, pending: 1 }]);
    expect(JSON.parse(box.store.open("conversation", String(rows[0]!.id), rows[0]!.sealed as Uint8Array)!.toString())).toEqual({ id: "g-1", name: "Day shift" });
    for (const table of ["inbox", "contacts"]) expect(box.store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  });

  it("is the channel's own account on another device, a reaction, or someone entering", async () => {
    const box = fixture(), one = message("mine", { ownNumber: true });
    await box.receive(one);
    await box.receive({ is: "reaction", of: "m1", reaction: "+", id: "r1", at: 1, conversation: one.conversation, from: LIA });
    await box.receive({ is: "joined", bot: false, id: "j2", at: 1, conversation: one.conversation, from: LIA });
    await box.settle();
    expect(box.delivered).toEqual([]);
    expect(box.store.db.prepare("SELECT count(*) AS n FROM inbox").get()!.n).toBe(0);
  });
});

describe("someone linked, once the channel is of another account", () => {
  it("is told once, and nothing they send gets a turn or stays", async () => {
    const asks: ("asked" | "waits")[] = ["asked", "waits"], unwanted = vi.fn(), askAgain = vi.fn(() => asks.shift() ?? null);
    const box = fixture({ askAgain, unwanted, personOf: () => null }), one = message("pay it", { media: [{ ref: "f1", kind: "image" }] });
    await box.receive(one);
    await box.receive(message("now"));
    await box.settle(MINUTE);
    expect([box.delivered, box.notices.map(([, what]) => what), box.waiting()]).toEqual([[], ["again"], 0]);
    expect(box.attends).not.toHaveBeenCalled();
    expect(askAgain).toHaveBeenCalledWith("c", LIA);
    expect(unwanted).toHaveBeenCalledTimes(2);
  });

  it("is not asked over a change to an old message, and still may ask for no more", async () => {
    const askAgain = vi.fn(() => "asked" as const), box = fixture({ askAgain, personOf: () => null });
    await box.receive(after(message("old"), { is: "edit", text: "other" }));
    await box.settle(MINUTE);
    expect([askAgain.mock.calls, box.notices, box.delivered, box.waiting()]).toEqual([[], [], [], 0]);
    await box.receive(message("stop"));
    await box.settle(MINUTE);
    expect([askAgain.mock.calls, box.notices.map(([, what]) => what)]).toEqual([[], ["stopped"]]);
  });
});

describe("an identity the service says is now another", () => {
  const change: Incoming = { is: "renamed", id: "r1", at: 1, conversation: { id: "v-id-lia", kind: "direct" }, from: { id: "id-lia" }, to: { id: "id-new" } };

  it("is told to who keeps the identities, and gives nobody a turn", async () => {
    const renamed = vi.fn(), box = fixture({ renamed });
    await box.receive(change);
    await box.settle();
    expect(renamed.mock.calls).toEqual([["c", "id-lia", { id: "id-new" }]]);
    expect(box.delivered).toEqual([]);
    expect(box.store.db.prepare("SELECT count(*) AS n FROM conversations").get()!.n).toBe(0);
  });

  it("is not taken as received when that fails, so the service says it again", async () => {
    const box = fixture({ renamed: () => { throw new Error("not now"); } });
    await expect(box.receive(change)).rejects.toThrow("not now");
  });
});

describe("that they wrote", () => {
  it("is told of the conversation before anything is delivered, and after what they ask of the server is kept", async () => {
    const seen: string[] = [], box = fixture({ wrote: (conversation) => { seen.push(`wrote ${box.store.db.prepare("SELECT count(*) AS n FROM stops").get()!.n} ${conversation.length > 0}`); }, deliver: async () => { seen.push("delivered"); } });
    await box.receive(message("hello"));
    await box.settle();
    expect(seen).toEqual(["wrote 0 true", "delivered"]);
    seen.length = 0;
    await box.receive(message("stop"));
    await box.settle();
    expect(seen).toEqual(["wrote 1 true"]);
  });
});
