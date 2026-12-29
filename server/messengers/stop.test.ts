// Nothing goes to who asked for no more, by any way out, but the answer to what they write after it (spec 2026-12-27-97,
// section 6). On the real queue, gate and database, with a connection that keeps what it was given.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MessengerChannel } from "../identity/messengers.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { MessengerConnection, Outgoing, Sent } from "./driver.ts";
import { createGate } from "./gate.ts";
import { createNotices } from "./notices.ts";
import { createOutbox, type Outcome, type OutItem } from "./outbox.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";
import { createWho } from "./who.ts";
import "../server-line-packs.ts";

const MINUTE = 60_000, NOTE = { ref: "f1", kind: "audio" as const, name: "note.mp3", mime: "audio/mpeg", bytes: 5 };
const ends: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

function fixture(person: string | null) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-stop-")), can = PROFILES.free;
  let store = openMessengers(dir), ids = 0, up = true;
  const conversation = createWho({ store, spaceOf: () => "one", personOf: () => null })
    .conversationOf("c", { is: "delete", of: "x", id: "n", at: 1, conversation: { id: "v-lia", kind: "direct" }, from: { id: "lia" } });
  store.db.prepare("UPDATE conversations SET owner = 'orders' WHERE id = ?").run(conversation);
  const link = testLink({ permissions: ["reply-direct", "start-user", "write-contact", "media"] });
  const sent: Outgoing[] = [], answers: (Sent | Promise<Sent>)[] = [], outcomes: Outcome[] = [];
  const now = { voice: null as (() => Promise<{ bytes: Buffer; mime: string } | null>) | null };
  const connection = { send: async (message: Outgoing) => { sent.push(message); return answers.shift() ?? { is: "sent", id: `s${++ids}` }; } } as unknown as MessengerConnection;
  const make = () => {
    const service = () => ({ space: "one", can });
    const gate = createGate({ startWaits: () => null, uses: () => true, store, blocks: createBlocks(store, () => "org/one"), service, personOf: () => person, accountBefore: () => false, messengers: { channel: () => ({ id: "c", on: true } as MessengerChannel), linkFor: () => link } });
    const outbox = createOutbox({
      store, gate, service, connectionOf: () => up ? connection : null, signatureOf: () => null, webOf: () => null, language: () => "en", log: () => {},
      voiceOf: async () => now.voice ? now.voice() : null, fileOf: () => async function* () { yield Buffer.from("bytes"); },
    });
    outbox.onOutcome((one) => { outcomes.push(one); });
    return { outbox, notices: createNotices({ enqueue: outbox.enqueue, personIn: gate.personIn, language: () => "en" }) };
  };
  let made = make();
  ends.push(() => { void made.outbox.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  return {
    conversation, sent, answers, now, settle, get store() { return store; }, get notices() { return made.notices; },
    /** They write: the key of what they wrote, a second after anything else. */
    async writes(id: string): Promise<string> {
      await settle(1_000);
      const key = store.refOf(`message/${conversation}`, id);
      store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES (?, ?, 1, ?)").run(conversation, key, Date.now());
      return key;
    },
    /** They write that they want no more. */
    async stops(): Promise<void> {
      await this.writes("stop");
      store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/one', ?, ?)").run(store.refOf("one", "lia"), Date.now());
    },
    says(text: string, more: Partial<OutItem> = {}) {
      const out = made.outbox.enqueue({ conversation, purpose: "reply", bot: "orders", ...(person === null ? {} : { person }), text, ...more });
      if (more.purpose === "notify-user" || more.purpose === "to-contact") store.db.prepare("INSERT INTO starts (id, channel, link, way, out, fresh, at) VALUES (?, 'c', 'l', 'order', ?, 0, 1)").run(`start-${out}`, out);
      return out;
    },
    texts: () => sent.map(({ text }) => text), whys: () => outcomes.map((one) => one.why ?? one.state),
    line(is: boolean) { up = is; made.outbox.changed("c"); },
    async restart() { const closing = made.outbox.close(); await settle(); await closing; store.close(); store = openMessengers(dir); made = make(); made.outbox.resume(); },
  };
}

describe.each([["a user", "lia"], ["a contact", null]])("after %s asks for no more", (_who, person) => {
  const START = person === null ? "to-contact" : "notify-user";

  describe.each([["", false], [", through a restart", true]])("nothing leaves%s", (_how, restarts) => {
    const goesOn = async (box: ReturnType<typeof fixture>) => { if (restarts) await box.restart(); await box.settle(30 * MINUTE); };

    it.each(["reply", "question", "notice", START] as const)("of a %s that waited in the queue", async (purpose) => {
      const box = fixture(person), asked = await box.writes("before");
      box.line(false);
      box.says("late", { purpose, ...(purpose === START ? {} : { answering: asked }) });
      await box.settle();
      await box.stops();
      box.line(true);
      await goesOn(box);
      expect(box.texts()).toEqual([]);
      expect(box.whys()).toEqual(["asked"]);
    });

    it.each([["its turn", { is: "later", afterMs: 10 * MINUTE, paced: true }], ["another try", { is: "later", afterMs: 10 * MINUTE }]] as const)("of what waited for %s", async (_what, wait) => {
      const box = fixture(person);
      box.answers.push(wait as Sent);
      box.says("late", { purpose: START });
      await box.settle();
      await box.stops();
      await goesOn(box);
      expect(box.texts()).toEqual(["late"]);
      expect(box.whys()).toEqual(["asked"]);
    });

    it("of the parts that had not gone", async () => {
      const box = fixture(person), asked = await box.writes("before");
      let went!: (sent: Sent) => void;
      box.answers.push(new Promise<Sent>((resolve) => { went = resolve; }));
      box.says("", { files: [1, 2].map((n) => ({ ref: `d${n}`, kind: "document" as const, name: `${n}.txt`, mime: "text/plain", bytes: 5 })), answering: asked });
      await box.settle();
      await box.stops();
      went({ is: "sent", id: "one" });
      await box.settle();
      await goesOn(box);
      expect(box.sent).toHaveLength(1);
      expect(box.whys()).toEqual(["asked"]);
    });

    it("of a recording that was being converted", async () => {
      const box = fixture(person), asked = await box.writes("before");
      let ready!: () => void;
      box.now.voice = () => new Promise((resolve) => { ready = () => resolve({ bytes: Buffer.from("opus"), mime: "audio/ogg; codecs=opus" }); });
      box.says("", { files: [NOTE], answering: asked });
      await box.settle();
      await box.stops();
      ready();
      await box.settle();
      await goesOn(box);
      expect(box.sent).toEqual([]);
      expect(box.whys()).toEqual(["asked"]);
    });

    it("of what nobody wrote for, nor of what was kept before that was told apart", async () => {
      const box = fixture(person);
      await box.stops();
      box.line(false);
      await box.writes("after");
      box.says("woken");
      box.says("forged", { answering: "z".repeat(43) });
      await goesOn(box);
      box.line(true);
      await box.settle();
      expect(box.texts()).toEqual([]);
      expect(box.whys()).toEqual(["asked", "asked"]);
    });
  });

  it("they are answered when they write again, and what a bot had to start still does not leave", async () => {
    const box = fixture(person);
    box.line(false);
    box.says("news", { purpose: START });
    await box.stops();
    box.says("here you are", { answering: await box.writes("after") });
    box.line(true);
    await box.settle();
    expect(box.texts()).toEqual(["here you are"]);
    expect(box.whys()).toEqual(["asked", "sent"]);
  });

  it("the server says that it heard, and nothing of the work asked for before", async () => {
    const box = fixture(person), asked = await box.writes("before");
    await box.stops();
    box.notices.work(box.conversation, "orders", "failed", asked);
    box.notices.work(box.conversation, "orders", "waits");
    box.notices.say(box.conversation, "unsupported");
    await box.settle();
    expect(box.sent).toHaveLength(1);
    expect(box.whys()).toEqual(["asked", "asked", "sent"]);
  });

  it("what is said of the work asked for before does not leave because they wrote again", async () => {
    const box = fixture(person), asked = await box.writes("before");
    await box.stops();
    await box.writes("after");
    box.notices.work(box.conversation, "orders", "failed", asked);
    box.notices.work(box.conversation, "orders", "failed", null);
    await box.settle();
    expect(box.sent).toEqual([]);
    box.notices.work(box.conversation, "orders", "waits");
    await box.settle();
    expect(box.sent).toHaveLength(1);
  });

  it("nothing leaves while whether they asked cannot be read", async () => {
    const box = fixture(person), asked = await box.writes("before");
    box.store.db.exec("ALTER TABLE blocks RENAME TO lost");
    box.says("hello", { answering: asked });
    await box.settle(30 * MINUTE);
    expect(box.sent).toEqual([]);
    box.store.db.exec("ALTER TABLE lost RENAME TO blocks");
    await box.settle(30 * MINUTE);
    expect(box.texts()).toEqual(["hello"]);
  });
});

describe("what a person at the keyboard wrote to who had asked for no more", () => {
  const HOUR = 3_600_000, signed = "Rui";

  it("is an answer for a day from their last message, checked again as it leaves", async () => {
    const f = fixture(null);
    await f.stops();
    const again = await f.writes("are you there");
    f.line(false);
    f.says("Yes, here.", { signed, answering: again });
    await f.settle(23 * HOUR);
    f.line(true);
    await f.settle(MINUTE);
    expect(f.texts()).toEqual(["*Rui*\nYes, here."]);

    f.line(false);
    f.says("And this.", { signed, answering: again });
    await f.settle(HOUR + MINUTE);
    f.line(true);
    await f.settle(MINUTE);
    expect([f.texts(), f.whys().at(-1)]).toEqual([["*Rui*\nYes, here."], "asked"]);
  });

  it("does not leave when it was written before they asked", async () => {
    const f = fixture(null), first = await f.writes("hello");
    f.line(false);
    f.says("Hello to you.", { signed, answering: first });
    await f.stops();
    f.line(true);
    await f.settle(MINUTE);
    expect([f.texts(), f.whys()]).toEqual([[], ["asked"]]);
  });
});
