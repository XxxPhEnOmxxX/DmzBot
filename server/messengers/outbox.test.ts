import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MessengerPermission } from "../../shared/messengers.ts";
import type { MessengerChannel, MessengerLink } from "../identity/messengers.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { MessengerAbilities, MessengerConnection, Outgoing, Sent } from "./driver.ts";
import { createGate, type Purpose } from "./gate.ts";
import { createNotices } from "./notices.ts";
import { createOutbox, type Outcome, type OutItem } from "./outbox.ts";
import { signatureOf } from "./sign.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";
import { createGroupMoves, numberingOf } from "./group-moves.ts";
import { createWho } from "./who.ts";
import "../server-line-packs.ts";

const MINUTE = 60_000, DAY = 86_400_000, WEB = "https://dmz.example/c/1";
const ends: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

function fixture({ can = PROFILES.replies as MessengerAbilities, permissions = ["reply-direct", "start-user", "write-contact", "media"] as MessengerPermission[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-outbox-"));
  let store = openMessengers(dir), ids = 0;
  const who = createWho({ store, spaceOf: () => "one", personOf: () => null });
  const conversationWith = (id: string, owner: string | null = "orders") => {
    const made = who.conversationOf("c", { is: "delete", of: "x", id: "n", at: 1, conversation: { id: `v-${id}`, kind: "direct" }, from: { id } });
    store.db.prepare("UPDATE conversations SET owner = ? WHERE id = ?").run(owner, made);
    return made;
  };
  const lia = conversationWith("lia"), eve = conversationWith("eve");
  const link = (bot: string): MessengerLink => testLink({ id: bot, to: { bot }, permissions, default: bot === "orders" });
  const now = { changed: 0, on: true, up: true, links: [link("orders")], files: { f1: "bytes" } as Record<string, string>, first: null as { why: "no-permission"; at: null } | { why: "paced"; at: number } | null, voice: null as (() => Promise<{ bytes: Buffer; mime: string } | null>) | null };
  const converted: number[] = [];
  const sent: Outgoing[] = [], answers: (Sent | Promise<Sent>)[] = [], outcomes: Outcome[] = [], logged: string[] = [];
  const connection = { send: async (message: Outgoing) => { sent.push(message); return answers.shift() ?? { is: "sent", id: `s${++ids}` }; } } as unknown as MessengerConnection;
  const messengers = { channel: () => ({ id: "c", on: now.on } as MessengerChannel), linksOf: () => now.links, linkFor: (_channel: string, bot: string) => now.links.find((one) => "bot" in one.to && one.to.bot === bot) ?? null };
  const make = () => {
    const service = () => ({ space: "one", can }), gate = createGate({ startWaits: () => null, groups: { standing: () => ({ is: "active", mode: "called", bots: ["orders"], readsSince: 1 }) }, uses: () => true, store, blocks: createBlocks(store, () => "org/one"), service, messengers, initiative: () => now.first, accountBefore: (_channel, at) => at <= now.changed, personOf: (_channel, _space, ref) => ref === store.refOf("one", "lia") ? "lia" : null });
    const outbox = createOutbox({
      store, gate, service, connectionOf: () => now.up ? connection : null, signatureOf: (channel, bot) => signatureOf({ messengers, nameOf: (one) => `Bot ${one}` }, channel, bot),
      webOf: () => WEB, language: () => "en", log: (line) => { logged.push(line); },
      voiceOf: async (_file, max) => { converted.push(max); return now.voice ? now.voice() : null; },
      fileOf: (ref) => now.files[ref] === undefined ? null : async function* () { yield Buffer.from(now.files[ref]!); },
    });
    outbox.onOutcome((one) => { outcomes.push(one); });
    return outbox;
  };
  let outbox = make();
  ends.push(() => { void outbox.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    dir, now, link, converted, sent, answers, outcomes, logged, lia, eve, get outbox() { return outbox; }, get store() { return store; },
    send(text: string, more: Partial<OutItem> = {}) {
      const out = outbox.enqueue({ conversation: lia, purpose: "reply", bot: "orders", person: "lia", text, ...more });
      if (more.purpose === "notify-user" || more.purpose === "to-contact") store.db.prepare("INSERT INTO starts (id, channel, link, way, out, fresh, at) VALUES (?, 'c', 'l', 'order', ?, 0, 1)").run(`start-${out}`, out);
      return out;
    },
    texts: () => sent.map(({ text }) => text), whys: () => outcomes.map((one) => one.why ?? one.state), settle: (ms = 0) => vi.advanceTimersByTimeAsync(ms),
    restart() { void outbox.close(); store.close(); store = openMessengers(dir); outbox = make(); outbox.resume(); },
    left: () => Number(store.db.prepare("SELECT count(*) AS n FROM outbox WHERE sealed IS NOT NULL").get()!.n),
  };
}
const held = () => { let open!: (sent: Sent) => void; const promise = new Promise<Sent>((resolve) => { open = resolve; }); return { promise, open }; };

describe("a voice note of the bot's", () => {
  const spoken = { ref: "f1", kind: "audio" as const, name: "note.mp3", mime: "audio/mpeg", bytes: 5 }, note = { bytes: Buffer.from("opus"), mime: "audio/ogg; codecs=opus" };
  const read = async (one: Outgoing) => { const parts: Uint8Array[] = []; for await (const part of one.media!.read()) parts.push(part); return Buffer.concat(parts).toString(); };

  it("leaves converted, as a voice note, within what the connection takes", async () => {
    const box = fixture();
    box.now.voice = async () => note;
    box.send("", { files: [spoken] });
    await box.settle();
    expect(box.sent[0]!.media).toMatchObject({ kind: "voice", mime: note.mime, name: "note.ogg", bytes: 4 });
    expect(await read(box.sent[0]!)).toBe("opus");
    expect(box.converted[0]).toBeGreaterThan(0);
    expect(box.converted[0]).toBeLessThanOrEqual(PROFILES.replies.media.out.voice);
    expect(box.left()).toBe(0);
  });

  it("is the same file when it goes again, also in another run of the server", async () => {
    const box = fixture();
    box.now.voice = async () => note;
    box.answers.push({ is: "later", afterMs: MINUTE });
    box.send("", { files: [spoken] });
    await box.settle();
    box.restart();
    await box.settle(5 * MINUTE);
    expect(box.converted).toHaveLength(1);
    expect(await Promise.all(box.sent.map(read))).toEqual(["opus", "opus"]);
  });

  it("is only the recording: what goes along with it stays what it is", async () => {
    const box = fixture();
    box.now.voice = async () => note;
    box.send("", { files: [spoken, { ref: "f2", kind: "document", name: "a.txt", mime: "text/plain", bytes: 5 }] });
    box.now.files.f2 = "paper";
    await box.settle();
    expect(box.converted).toHaveLength(1);
    expect(box.sent.map(({ media }) => media!.kind)).toEqual(["voice", "document"]);
    expect(await Promise.all(box.sent.map(read))).toEqual(["opus", "paper"]);
  });

  it("goes as the sound file it is when it could not be converted, asked once", async () => {
    const box = fixture();
    box.answers.push({ is: "later", afterMs: MINUTE });
    box.send("", { files: [spoken] });
    await box.settle(5 * MINUTE);
    expect(box.sent.map(({ media }) => media!.kind)).toEqual(["audio", "audio"]);
    expect(box.converted).toHaveLength(1);
  });

  it("is not converted for a connection with no voice notes, without the permission, or for a file that is no recording", async () => {
    const { voice: _voice, ...out } = PROFILES.replies.media.out, mute = fixture({ can: { ...PROFILES.replies, media: { ...PROFILES.replies.media, out: { ...out, voice: 0 } } } });
    mute.send("", { files: [spoken] });
    const barred = fixture({ permissions: ["reply-direct"] });
    barred.send("", { files: [spoken] });
    const paper = fixture();
    paper.send("", { files: [{ ...spoken, kind: "document" }] });
    await mute.settle();
    expect([mute.converted, barred.converted, paper.converted]).toEqual([[], [], []]);
  });

  it("is judged again after the conversion: what may no longer leave stays", async () => {
    const box = fixture();
    box.now.voice = async () => { box.now.links = []; return note; };
    box.send("", { files: [spoken] });
    await box.settle();
    expect(box.sent).toEqual([]);
    expect(box.whys()).toEqual(["no-link"]);
  });
});

describe("what leaves", () => {
  it("goes to the conversation by its service's id, is told, and its content is gone", async () => {
    const box = fixture(), id = box.send("the press is back", { from: { thread: "t1", message: "m1" } });
    await box.settle();
    expect(box.sent).toEqual([{ conversation: "v-lia", id: expect.stringContaining(id), reply: true, text: "the press is back" }]);
    expect(box.outcomes).toEqual([{ id, conversation: box.lia, purpose: "reply", state: "sent", thread: "t1", message: "m1" }]);
    expect(box.left()).toBe(0);
    expect(box.store.db.prepare("SELECT sent_ref AS ref FROM outbox").get()!.ref).toBe(box.store.refOf(`message/${box.lia}`, "s1"));
    box.store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(join(box.dir, "messengers.db")).toString("latin1")).not.toContain("the press");
  });

  it("is an answer only when someone wrote", async () => {
    const box = fixture();
    for (const purpose of ["reply", "question", "notice", "notify-user"] as const) box.send(purpose, { purpose });
    await box.settle();
    expect(box.sent.map(({ reply }) => reply)).toEqual([true, true, true, false]);
  });

  it("has no secret in it", async () => {
    const box = fixture(), secret = `sk-ant-api03-${"a1B2".repeat(12)}`;
    box.send(`the key is ${secret}`);
    await box.settle();
    expect(box.texts()[0]).toContain("the key is");
    expect(box.texts()[0]).not.toContain(secret);
  });

  it("carries a file of the conversation, read from the start at each try", async () => {
    const box = fixture();
    box.send("", { files: [{ ref: "f1", kind: "document", name: "a.txt", mime: "text/plain", bytes: 5 }] });
    await box.settle();
    const media = box.sent[0]!.media!;
    for (let n = 0; n < 2; n++) {
      const parts: Uint8Array[] = [];
      for await (const part of media.read()) parts.push(part);
      expect(Buffer.concat(parts).toString()).toBe("bytes");
    }
    delete box.now.files.f1;
    box.send("", { files: [{ ref: "f1", kind: "document", name: "a.txt", mime: "text/plain", bytes: 5 }] });
    await box.settle();
    expect(box.whys()).toEqual(["sent", "no-file"]);
  });

  it("to who has no account never has an address of the web", async () => {
    const box = fixture({ permissions: ["reply-direct"] }), files = [{ ref: "f1", kind: "document" as const, name: "a.txt", mime: "text/plain", bytes: 5 }];
    box.send("", { files });
    box.send("", { files, conversation: box.eve, person: undefined });
    await box.settle();
    expect(box.texts()[0]).toContain(WEB);
    expect(box.texts()[1]).toContain("a.txt");
    expect(box.texts()[1]).not.toContain("https://");
  });

  it("is refused when there is nothing to say, or nowhere to say it", () => {
    const box = fixture();
    expect(() => box.send(" ")).toThrow();
    expect(() => box.send("hi", { conversation: "none" })).toThrow();
    expect(() => box.send("hi", { purpose: "to-group" })).toThrow();
  });
});

describe("in a group", () => {
  function inGroup() {
    const box = fixture({ permissions: ["groups", "media"] });
    const group = createWho({ store: box.store, spaceOf: () => "one", personOf: () => null }).conversationOf("c", { is: "delete", of: "x", id: "n", at: 1, conversation: { id: "g", kind: "group" }, from: { id: "eve" } });
    return { ...box, say: (text: string, more: Partial<OutItem> = {}) => box.outbox.enqueue({ conversation: group, purpose: "reply", bot: "orders", text, ...more }) };
  }

  it("has an answer go ahead of what the bot says first, which is held while the pace says so and cancelled when it may no more", async () => {
    const box = inGroup();
    box.now.first = { why: "paced", at: Date.now() + MINUTE };
    box.say("first", { purpose: "to-group", about: "initiative", waitsUntil: Date.now() + 1_000 });
    await box.settle(2_000);
    box.say("answer");
    await box.settle();
    expect(box.sent.map(({ text }) => text)).toEqual(["answer"]);
    box.now.first = { why: "no-permission", at: null };
    await box.settle(2 * MINUTE);
    expect([box.sent.length, box.whys()]).toEqual([1, ["sent", "no-permission"]]);
  });

  it("quotes the message it answers, in the first of its parts, and says it again after a restart", async () => {
    const box = inGroup(), max = PROFILES.replies.text.max;
    box.answers.push({ is: "later", afterMs: MINUTE });
    box.say(`${"a ".repeat(max * 0.6)}\n\n${"b ".repeat(max * 0.3)}`, { quotes: "m-7" });
    await box.settle();
    await box.settle(5 * MINUTE);
    expect(box.sent.map(({ replyTo }) => replyTo)).toEqual(["m-7", "m-7", undefined]);
  });

  it("goes on by the id the group has when it leaves, quoting nothing of before by its number", async () => {
    const box = inGroup(), { store } = box, moves = createGroupMoves({ store, decided: () => true });
    box.answers.push({ is: "later", afterMs: MINUTE }, { is: "sent", id: "9" });
    box.say("the total", { quotes: "m-7" });
    await box.settle();
    const { group } = moves.moved("c", "g", "g2") as { group: string };
    await box.settle(5 * MINUTE);
    box.say("and more", { quotes: "m-1" });
    await box.settle();
    expect(box.sent.map(({ conversation, replyTo }) => [conversation, replyTo])).toEqual([["g", "m-7"], ["g2", undefined], ["g2", "m-1"]]);
    const said = store.db.prepare("SELECT sent_ref AS ref FROM outbox ORDER BY number").get()!.ref;
    expect(said).toBe(store.refOf(numberingOf(store, group), "9"));
    expect(said, "another message had that number").not.toBe(store.refOf(numberingOf(store, group, store.refOf("conversation/c", "g")), "9"));
  });

  it("keeps the quoted id out of the clear", () => {
    const box = inGroup();
    box.now.up = false;
    box.say("hi", { quotes: "quoted-message-id" });
    expect(readFileSync(join(box.dir, "messengers.db")).includes("quoted-message-id") || readFileSync(join(box.dir, "messengers.db-wal")).includes("quoted-message-id")).toBe(false);
  });

  it("never offers choices", async () => {
    const box = inGroup();
    box.say("which one?", { purpose: "question", choices: ["this", "that"] });
    await box.settle();
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]!.choices).toBeUndefined();
    expect(box.sent[0]!.text, "it asks in plain words").toMatch(/this[\s\S]*that/);
  });

  it("never says where it is on the web", async () => {
    const box = inGroup();
    box.say("here", { files: [{ ref: "f1", kind: "document", name: "a.txt", mime: "text/plain", bytes: 10 ** 12 }] });
    await box.settle();
    expect(box.texts().join()).toContain("a.txt");
    expect(box.texts().join()).not.toContain("https://");
  });

  it("has more than three parts go as a file", async () => {
    const box = inGroup();
    box.say("word ".repeat(PROFILES.replies.text.max));
    await box.settle();
    expect(box.sent.length).toBeLessThanOrEqual(3);
    expect(box.sent.some(({ media }) => media?.kind === "document")).toBe(true);
  });
});

describe("the check is made when it leaves", () => {
  it.each([
    ["the permission", "no-permission", (box: ReturnType<typeof fixture>) => { box.now.links = [{ ...box.link("orders"), permissions: [] }]; }],
    ["the channel", "channel-off", (box: ReturnType<typeof fixture>) => { box.now.on = false; }],
    ["the conversation", "not-owner", (box: ReturnType<typeof fixture>) => { box.store.db.exec("UPDATE conversations SET owner = 'press'"); }],
  ])("and %s taken since holds it, with why", async (_what, why, take) => {
    const box = fixture(), first = held();
    box.answers.push(first.promise);
    box.send("one");
    box.send("two", { from: { thread: "t", message: "m2" } });
    await box.settle();
    take(box);
    first.open({ is: "sent", id: "x" });
    await box.settle();
    expect(box.texts()).toEqual(["one"]);
    expect(box.outcomes[1]).toMatchObject({ state: "failed", why, message: "m2" });
    expect(box.left()).toBe(0);
  });

  it("between the parts of one message too", async () => {
    const box = fixture({ can: { ...PROFILES.replies, text: { max: 20, style: "plain" } } }), first = held();
    box.answers.push(first.promise);
    box.send("the first part\n\nthe second part");
    await box.settle();
    box.now.on = false;
    first.open({ is: "sent", id: "x" });
    await box.settle();
    expect(box.texts()).toEqual(["the first part"]);
    expect(box.whys()).toEqual(["channel-off"]);
  });
});

describe("the order", () => {
  it("is one at a time in a conversation, and one that waits holds no other", async () => {
    const box = fixture(), first = held();
    box.answers.push(first.promise);
    box.send("l1");
    box.send("l2");
    await box.settle();
    box.send("e1", { conversation: box.eve, person: undefined });
    await box.settle();
    expect(box.texts()).toEqual(["l1", "e1"]);
    first.open({ is: "sent", id: "x" });
    await box.settle();
    expect(box.texts()).toEqual(["l1", "e1", "l2"]);
  });

  it("waits while the channel is out, and goes on when it is back", async () => {
    const box = fixture();
    box.now.up = false;
    box.send("one");
    box.send("two");
    await box.settle(10 * MINUTE);
    expect(box.sent).toEqual([]);
    box.now.up = true;
    box.outbox.changed("c");
    await box.settle();
    expect(box.texts()).toEqual(["one", "two"]);
  });
});

describe("the watch over a conversation", () => {
  it("misses nothing said, and no channel back, at the very moment it ends", async () => {
    for (let ticks = 0; ticks < 12; ticks++) {
      const box = fixture();
      box.send("one");
      await box.settle();
      box.send("two");
      for (let n = 0; n < ticks; n++) await Promise.resolve();
      box.send("three");
      await box.settle();
      expect(box.texts(), `after ${ticks}`).toEqual(["one", "two", "three"]);
      box.now.up = false;
      box.send("four");
      for (let n = 0; n < ticks; n++) await Promise.resolve();
      box.now.up = true;
      box.outbox.changed("c");
      await box.settle();
      expect(box.texts(), `back after ${ticks}`).toHaveLength(4);
    }
  });

  it("goes on after an error of its own, which is logged without the content", async () => {
    const box = fixture();
    box.store.db.exec("CREATE TRIGGER broken BEFORE UPDATE ON outbox BEGIN SELECT RAISE(ABORT, 'secret-text'); END");
    box.send("secret-text");
    await box.settle();
    box.store.db.exec("DROP TRIGGER broken");
    await box.settle(MINUTE);
    expect(box.texts()).toEqual(["secret-text"]);
    expect(box.logged.length).toBeGreaterThan(0);
    expect(box.logged.join()).not.toContain("secret-text");
  });
});

describe("what a bot starts", () => {
  const started = (box: ReturnType<typeof fixture>, text: string) => box.send(text, { purpose: "notify-user" });
  it("does not leave once its way is taken from the link, also what was waiting, and answers still do", async () => {
    const box = fixture({ can: { ...PROFILES.replies, starts: "free" } });
    started(box, "one");
    await box.settle();
    box.now.up = false;
    started(box, "two");
    box.now.links = box.now.links.map((link) => ({ ...link, start: { ways: ["own"], orders: "users", perDay: 20 } }));
    box.now.up = true;
    box.outbox.changed("c");
    box.send("answer");
    await box.settle(MINUTE);
    expect(box.texts()).toEqual([expect.stringContaining("one"), expect.stringContaining("answer")]);
    expect(box.whys()).toEqual(["sent", "no-permission", "sent"]);
  });

  it("does not leave when the way it was started is not recorded", async () => {
    const box = fixture({ can: { ...PROFILES.replies, starts: "free" } });
    box.outbox.enqueue({ conversation: box.lia, purpose: "notify-user", bot: "orders", person: "lia", text: "from nowhere" });
    await box.settle();
    expect([box.sent, box.whys()]).toEqual([[], ["no-permission"]]);
  });
});

describe("a message that waits its turn, for the sake of the account", () => {
  const HOUR = 60 * MINUTE, paced = (afterMs: number): Sent => ({ is: "later", afterMs, paced: true });
  const start = (box: ReturnType<typeof fixture>, text = "news") => box.send(text, { purpose: "notify-user" });
  const free = () => fixture({ can: { ...PROFILES.replies, starts: "free" } });

  it("goes in the end, however many times it was told to wait", async () => {
    const box = free();
    for (let n = 0; n < 20; n++) box.answers.push(paced(MINUTE));
    start(box);
    await box.settle(20 * MINUTE - 1);
    expect(box.outcomes).toEqual([]);
    await box.settle(1);
    expect(box.whys()).toEqual(["sent"]);
    expect(box.sent).toHaveLength(21);
    expect(new Set(box.sent.map(({ id }) => id)).size).toBe(1);
  });

  it("is given up after a day of it, told apart from the tries of a service that does not answer", async () => {
    const box = free();
    for (let n = 0; n < 5; n++) box.answers.push(paced(100 * HOUR));
    start(box);
    await box.settle(DAY - 1);
    expect([box.sent.length, box.outcomes]).toEqual([1, []]);
    await box.settle(1);
    expect(box.sent, "asked a last time").toHaveLength(2);
    expect(box.whys()).toEqual(["paced"]);
    expect(box.left()).toBe(0);
  });

  it("counts that day from the first wait, through a restart", async () => {
    const box = free();
    for (let n = 0; n < 5; n++) box.answers.push(paced(20 * HOUR));
    start(box);
    await box.settle(10 * HOUR);
    box.restart();
    await box.settle(14 * HOUR - 1);
    expect(box.outcomes).toEqual([]);
    await box.settle(1);
    expect(box.whys()).toEqual(["paced"]);
  });

  it("still loses a try each time the service itself does not take it", async () => {
    const box = free();
    for (let n = 0; n < 6; n++) box.answers.push(paced(1), { is: "later", afterMs: 1 });
    start(box);
    await box.settle(HOUR);
    expect(box.whys()).toEqual(["too-many"]);
    expect(box.sent).toHaveLength(12);
  });

  it("holds no answer behind it, said before or during the wait, and keeps the order of the rest", async () => {
    const box = free();
    box.answers.push(paced(HOUR));
    start(box, "news 1");
    start(box, "news 2");
    box.send("answer 1");
    await box.settle();
    expect(box.texts()).toEqual(["news 1", "answer 1"]);
    await box.settle(MINUTE);
    box.send("answer 2");
    await box.settle();
    expect(box.texts(), "the wait does not have to end first").toEqual(["news 1", "answer 1", "answer 2"]);
    await box.settle(HOUR);
    expect(box.texts()).toEqual(["news 1", "answer 1", "answer 2", "news 1", "news 2"]);
  });

  it("goes when it is time even if an answer behind it has to wait longer", async () => {
    const box = free();
    box.answers.push(paced(MINUTE), { is: "later", afterMs: 5 * MINUTE });
    start(box);
    box.send("answer");
    await box.settle(MINUTE);
    expect(box.texts()).toEqual(["news", "answer", "news"]);
    await box.settle(5 * MINUTE);
    expect(box.texts()).toEqual(["news", "answer", "news", "answer"]);
  });

  it("holds those behind it when it is an answer itself", async () => {
    const box = free();
    box.answers.push(paced(MINUTE));
    box.send("one");
    box.send("two");
    await box.settle(MINUTE - 1);
    expect(box.texts()).toEqual(["one"]);
    await box.settle(1);
    expect(box.texts()).toEqual(["one", "one", "two"]);
  });

  it("stays when the person asks for no more while it waits", async () => {
    const box = free();
    box.answers.push(paced(HOUR));
    start(box);
    await box.settle(MINUTE);
    box.store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/one', ?, 1)").run(box.store.refOf("one", "lia"));
    await box.settle(HOUR);
    expect(box.sent).toHaveLength(1);
    expect(box.whys()).toEqual(["asked"]);
  });
});

describe("when it does not go", () => {
  it("waits as long as the service says, and those behind it too", async () => {
    const box = fixture();
    box.answers.push({ is: "later", afterMs: 5 * MINUTE });
    box.send("one");
    box.send("two");
    await box.settle(5 * MINUTE - 1);
    expect(box.texts()).toEqual(["one"]);
    await box.settle(1);
    expect(box.texts()).toEqual(["one", "one", "two"]);
    expect(box.sent[1]!.id).toBe(box.sent[0]!.id);
  });

  it("gives up after six tries, says why, and lets the next go", async () => {
    const box = fixture();
    for (let n = 0; n < 6; n++) box.answers.push({ is: "later", afterMs: 1 });
    box.send("one");
    box.send("two");
    await box.settle(60 * MINUTE);
    expect(box.texts()).toEqual([...Array.from({ length: 6 }, () => "one"), "two"]);
    expect(box.whys()).toEqual(["too-many", "sent"]);
  });

  it("is over at once when the service refuses", async () => {
    const box = fixture();
    box.answers.push({ is: "refused", why: "window" });
    box.send("one");
    await box.settle(60 * MINUTE);
    expect(box.sent).toHaveLength(1);
    expect(box.whys()).toEqual(["window"]);
  });

  it.each([["reply", 2], ["question", 2], ["notice", 2], ["notify-user", 1], ["to-contact", 1]] as const)("in doubt, a %s is tried %i time(s)", async (purpose: Purpose, times) => {
    const box = fixture({ can: { ...PROFILES.replies, starts: "free" } });
    for (let n = 0; n < 6; n++) box.answers.push({ is: "unknown" });
    box.send("one", { purpose });
    await box.settle(60 * MINUTE);
    expect(box.sent).toHaveLength(times);
    expect(box.whys()).toEqual(["in-doubt"]);
  });

  it("in doubt, where the same id never doubles, is tried like any other, with that id", async () => {
    const box = fixture({ can: PROFILES.free });
    for (let n = 0; n < 6; n++) box.answers.push({ is: "unknown" });
    box.send("one", { purpose: "notify-user" });
    await box.settle(60 * MINUTE);
    expect(box.sent).toHaveLength(6);
    expect(new Set(box.sent.map(({ id }) => id)).size).toBe(1);
  });

  it("counts a stop of the server while sending as a doubt", async () => {
    for (const [purpose, sent] of [["reply", 2], ["notify-user", 1]] as const) {
      const box = fixture();
      box.answers.push(new Promise(() => {}));
      box.send("one", { purpose });
      await box.settle();
      box.restart();
      await box.settle(60 * MINUTE);
      expect(box.sent, purpose).toHaveLength(sent);
      expect(box.whys(), purpose).toEqual([sent === 2 ? "sent" : "in-doubt"]);
    }
  });

  it("does not send again the parts that went", async () => {
    const box = fixture({ can: { ...PROFILES.replies, text: { max: 20, style: "plain" } } });
    box.answers.push({ is: "sent", id: "a" }, { is: "later", afterMs: 1 });
    box.send("the first part\n\nthe second part");
    await box.settle();
    box.restart();
    await box.settle(MINUTE);
    expect(box.texts()).toEqual(["the first part", "the second part", "the second part"]);
    expect(new Set(box.sent.map(({ id }) => id)).size).toBe(2);
    expect(box.whys()).toEqual(["sent"]);
  });
});

describe("the signature", () => {
  it("is there only with two bots or more on the channel, as it is when the message leaves", async () => {
    const box = fixture();
    box.send("one");
    await box.settle();
    box.answers.push({ is: "later", afterMs: 1 });
    box.send("two");
    await box.settle();
    box.now.links = [box.link("orders"), box.link("press")];
    await box.settle(MINUTE);
    expect(box.texts()).toEqual(["one", "two", "**Bot orders**\ntwo"]);
  });

  it("is not on what the server says", async () => {
    const box = fixture();
    box.now.links = [box.link("orders"), box.link("press")];
    box.send("wait", { purpose: "notice" });
    await box.settle();
    expect(box.texts()).toEqual(["wait"]);
  });

  it("is a name with no mark and no second line in it", () => {
    const messengers = { linksOf: () => [{ to: { bot: "a" } }, { to: { own: true } }] as MessengerLink[], linkFor: () => ({}) as MessengerLink };
    expect(signatureOf({ messengers, nameOf: () => "*Or_ders*\n`x`" }, "c", "a")).toBe("Orders x");
    expect(signatureOf({ messengers: { ...messengers, linkFor: () => null }, nameOf: () => "A" }, "c", "a"), "a bot that serves no more does not count").toBeNull();
  });
});

it("forgets what left thirty days before, and never what waits", async () => {
  const box = fixture();
  box.send("gone");
  await box.settle();
  box.now.up = false;
  box.send("waits");
  await box.settle();
  vi.setSystemTime(Date.now() + 31 * DAY);
  box.restart();
  expect(box.store.db.prepare("SELECT count(*) AS n FROM outbox").get()!.n).toBe(1);
  expect(box.left()).toBe(1);
});

it("says what the server says in the language of who reads it, a stranger included", async () => {
  const box = fixture(), notices = createNotices({ enqueue: box.outbox.enqueue, personIn: (conversation) => conversation === box.lia ? "lia" : null, language: (person) => person === "lia" ? "pt-br" : "en" });
  for (const what of ["offered", "linked", "taken", "limit", "refused"] as const) notices.say(box.lia, what);
  notices.say(box.eve, "refused");
  notices.work(box.lia, "orders", "waits");
  await box.settle();
  expect(box.sent).toHaveLength(7);
  expect(new Set(box.texts()).size).toBe(7);
  for (const text of box.texts()) expect(text).not.toMatch(/server\.|\{/);
});

it("signs what an operator wrote with their name, whichever bot has the conversation, also after a restart", async () => {
  const box = fixture();
  box.now.links.push(box.link("other"));
  box.now.up = false;
  box.send("It leaves on Monday", { signed: "Rui Reis" });
  box.restart();
  box.now.up = true;
  box.outbox.changed("c");
  await box.settle(MINUTE);
  expect(box.texts()).toEqual([expect.stringMatching(/^\W*Rui Reis\W*\nIt leaves on Monday$/)]);
});

it("what waited for the account before fails, and what is said after the change goes", async () => {
  const box = fixture();
  box.now.up = false;
  box.send("for the old number");
  await box.settle(MINUTE);
  box.now.changed = Date.now();
  await box.settle(1);
  box.now.up = true;
  box.outbox.changed("c");
  await box.settle();
  box.send("for the new one");
  await box.settle();
  expect([box.texts().map((text) => text?.includes("new one")), box.whys(), box.left()]).toEqual([[true], ["other-account", "sent"], 0]);
});

describe("a message the service took and then did not deliver", () => {
  const rowOf = (box: ReturnType<typeof fixture>, id: string) => box.store.db.prepare("SELECT state, why, sent_ref FROM outbox WHERE id = ?").get(id);

  it("turns from sent to failed, with the reason, once, and does not go again", async () => {
    const box = fixture(), id = box.send("one", { purpose: "to-contact" });
    await box.settle();
    for (const why of ["held-back", "held-back", "gone"] as const) box.outbox.notDelivered("c", `${id}-0`, why);
    await box.settle(60 * MINUTE);
    expect(box.outcomes).toMatchObject([{ id, state: "sent" }, { id, conversation: box.lia, purpose: "to-contact", state: "failed", why: "held-back" }]);
    expect(rowOf(box, id)).toMatchObject({ state: "failed", why: "held-back" });
    expect(rowOf(box, id)!.sent_ref, "it still counts among what was started").not.toBeNull();
    expect(box.sent).toHaveLength(1);
  });

  it("is nothing when it is of another channel, unknown, or no longer kept", async () => {
    const box = fixture(), id = box.send("one");
    await box.settle();
    box.outbox.notDelivered("another", `${id}-0`, "gone");
    for (const other of [id, "x-0", "", `${id}-`, `${id}-0-0`]) box.outbox.notDelivered("c", other, "gone");
    expect(box.whys()).toEqual(["sent"]);
    box.store.db.prepare("DELETE FROM outbox").run();
    box.outbox.notDelivered("c", `${id}-0`, "gone");
    expect(box.whys()).toEqual(["sent"]);
  });

  it("leaves alone what nobody knows to have been taken: it goes again", async () => {
    const box = fixture();
    box.answers.push({ is: "unknown" });
    const id = box.send("one");
    await box.settle();
    box.outbox.notDelivered("c", `${id}-0`, "held-back");
    await box.settle(60 * MINUTE);
    expect(box.sent).toHaveLength(2);
    expect(box.whys()).toEqual(["sent"]);
  });

  it("marks the whole of it when only a part was lost, and the parts still to go do not", async () => {
    const box = fixture(), files = [{ ref: "f1", kind: "document" as const, name: "a.pdf", mime: "application/pdf", bytes: 5 }], last = held();
    box.answers.push({ is: "sent", id: "p0" }, last.promise);
    const id = box.send("one", { files: [...files, ...files] });
    await box.settle();
    expect(box.sent).toHaveLength(2);
    box.outbox.notDelivered("c", `${id}-0`, "window");
    last.open({ is: "sent", id: "p1" });
    await box.settle(60 * MINUTE);
    expect(box.sent).toHaveLength(2);
    expect(box.whys()).toEqual(["window-late"]);
    expect(rowOf(box, id)).toMatchObject({ state: "failed", why: "window-late" });
    expect(box.left()).toBe(0);
    box.send("two");
    await box.settle();
    expect(box.texts().at(-1), "and what follows goes").toContain("two");
  });
});

it("choices go with the word that opens them where they are a list, in the language of who reads", async () => {
  const box = fixture();
  box.send("which?", { choices: ["a", "b"], purpose: "question" });
  box.send("none");
  await box.settle();
  expect(box.sent[0]).toMatchObject({ choices: ["a", "b"], openChoices: "See the options" });
  expect(box.sent[0]!.openChoices!.length).toBeLessThanOrEqual(20);
  expect(box.sent[1]).not.toHaveProperty("openChoices");
});

it("takes back a message that waits for its time, which then never leaves, and nothing else", async () => {
  const box = fixture();
  const later = box.send("later", { waitsUntil: Date.now() + DAY }), now = box.send("now");
  box.outbox.cancel(later);
  await box.settle(2 * DAY);
  expect([box.texts(), box.outcomes.map(({ id, state, why }) => [id, state, why])]).toEqual([["now"], [[later, "failed", "closed"], [now, "sent", undefined]]]);
  box.outbox.cancel(now);
  expect(box.outcomes).toHaveLength(2);
});
