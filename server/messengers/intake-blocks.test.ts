// "Stop" and "return" as they come in, and what an admin's block does to who writes (spec, section 11).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { createIntake, type IntakeDeps, type Received } from "./intake.ts";
import { createOwners } from "./owner.ts";
import { goBy, stillClock } from "./testing/clock.ts";

const LIA: Sender = { id: "lia" }, EVE: Sender = { id: "eve" };
const ends: (() => void)[] = [];
beforeEach(() => { stillClock(1_800_000_000_000); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

let ids = 0;
type Text = Extract<Incoming, { is: "message" }>;

/** Lia is linked; Eve is someone outside. */
function fixture(more: Partial<IntakeDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-intake-blocks-")), store = openMessengers(dir), blocks = createBlocks(store, (channel) => (channel === "far" ? "org/two" : "org/one"));
  const delivered: Received[] = [], notices: string[] = [], ended: string[][] = [], unwanted = vi.fn();
  const brought = vi.fn<IntakeDeps["brought"]>(() => null);
  const intake = createIntake({
    store, blocks, service: () => ({ space: "one" }), personOf: (_channel, _space, ref) => (ref === store.refOf("one", "lia") ? "p_lia" : null), brought, waitsForYes: () => false, askAgain: () => null, unwanted,
    attends: (_conversation, person) => ({ bot: "orders", link: "l1", by: "default", as: person ? "person" : "contact" }),
    deliver: async (item) => { delivered.push(item); }, notice: (_conversation, what) => { notices.push(what); }, ended: async (channel, contact) => { ended.push([channel, contact]); }, log: () => {}, ...more,
  });
  ends.push(() => { intake.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const contactOf = (from: Sender, channel = "c") => String(store.db.prepare("SELECT id FROM contacts WHERE channel = ? AND ref = ?").get(channel, store.refOf("one", from.id))!.id);
  const wished: string[] = [];
  blocks.onWish((wish) => { wished.push(wish); });
  return {
    wished, store, blocks, intake, notices, ended, unwanted, brought, delivered, contactOf,
    async writes(text: string | undefined, { from = EVE, channel = "c", missed = false, ...rest }: Partial<Text> & { channel?: string; missed?: boolean } = {}) {
      await intake.receive(channel, { is: "message", id: `m${++ids}`, at: Date.now() - 7_000, conversation: { id: `v-${from.id}`, kind: "direct" }, from, text, forwarded: false, mentioned: false, ownNumber: false, ...rest }, { missed });
      await goBy();
    },
    settle: goBy,
    texts: () => delivered.flatMap((item) => item.messages.map(({ text }) => text)),
    standing: (from: Sender = EVE, channel = "c") => blocks.standing(channel, contactOf(from, channel)),
    waiting: () => Number(store.db.prepare("SELECT count(*) AS n FROM inbox WHERE sealed IS NOT NULL").get()!.n),
  };
}

describe("someone who asks for no more messages", () => {
  it("is not given to the bot, has their work ended and is told once; and it holds on every channel of the organization there", async () => {
    const box = fixture(), now = Date.now();
    await box.writes("hello");
    await box.writes("hello", { channel: "d" });
    await box.writes("hello", { channel: "far" });
    await box.writes("Parar");
    expect(box.texts()).toEqual(["hello", "hello", "hello"]);
    expect(box.notices).toEqual(["stopped"]);
    expect(box.wished, "who listens for the wish").toEqual(["asked"]);
    expect(box.ended).toEqual([["c", box.contactOf(EVE)]]);
    // By when it was received here: the clock of the service is not ours.
    expect([box.standing(), box.standing(EVE, "d"), box.standing(EVE, "far")]).toEqual([{ asked: now, admin: false }, { asked: now, admin: false }, { asked: null, admin: false }]);
    await box.settle(5_000);
    await box.writes("parar");
    expect(box.notices).toEqual(["stopped"]);
    expect(box.standing()).toEqual({ asked: now + 5_000, admin: false });
    expect(box.waiting()).toBe(0);
  });

  it("may come back by any of those channels, and is known by what they tell of themselves later", async () => {
    const box = fixture(), phone = "+5511987654321", other: Sender = { id: "eve-elsewhere", phone };
    await box.writes("parar");
    await box.writes("hello", { from: { ...EVE, phone } });
    await box.writes("hello", { from: other, channel: "d" });
    expect(box.standing(other, "d").asked, "the same phone, by another id").not.toBeNull();
    await box.writes("voltar", { from: { ...EVE, phone }, channel: "d" });
    expect([box.notices, box.standing().asked]).toEqual([["stopped", "returned"], null]);
  });

  it("is answered when they write again, and told again when they ask again after that", async () => {
    const box = fixture();
    await box.writes("parar");
    await box.writes("is it ready?");
    expect(box.texts()).toEqual(["is it ready?"]);
    await box.writes("parar");
    expect(box.notices).toEqual(["stopped", "stopped"]);
  });

  it("is a bot's again with \"return\", which is an ordinary word to who never asked", async () => {
    const box = fixture();
    await box.writes("voltar");
    await box.writes("parar");
    await box.writes("Voltar");
    expect(box.texts()).toEqual(["voltar"]);
    expect(box.notices).toEqual(["stopped", "returned"]);
    expect(box.standing()).toEqual({ asked: null, admin: false });
  });

  it("may be someone nobody answers, or linked", async () => {
    const box = fixture({ attends: () => ({ refuse: "strangers" }) });
    await box.writes("parar");
    await box.writes("parar", { from: LIA });
    expect(box.notices).toEqual(["stopped", "stopped"]);
  });

  it("is not who writes about stopping, or sends such words from elsewhere", async () => {
    const box = fixture();
    await box.writes("vou parar a máquina");
    await box.writes("parar", { forwarded: true });
    await box.writes("parar", { media: [{ ref: "f", kind: "image" }] });
    await box.writes("parar", { choice: "parar" });
    expect([box.delivered.length, box.notices, box.standing()]).toEqual([4, [], { asked: null, admin: false }]);
  });

  it("is told when the work could not end at first, and once", async () => {
    let stuck = true;
    const box = fixture({ ended: async () => { if (stuck) throw new Error("the engine is stuck"); } });
    await box.writes("parar");
    expect([box.standing().asked, box.notices, box.waiting()]).toEqual([Date.now(), [], 1]);
    stuck = false;
    await box.settle(1_000);
    expect([box.notices, box.waiting()]).toEqual([["stopped"], 0]);
  });

  it("is heard among what was written while the channel was away, and the rest goes on", async () => {
    const box = fixture();
    await box.writes("one", { missed: true });
    await box.writes("parar", { missed: true });
    await box.writes("two", { missed: true });
    await box.settle(2_000);
    expect([box.texts(), box.notices]).toEqual([["one", "two"], ["stopped"]]);
  });
});

describe("\"stop\" from someone linked", () => {
  it("stops the work under way there, and asks for no more only with none", async () => {
    let meant: "work" | null = "work";
    const asked = vi.fn(() => meant), box = fixture({ meant: asked });
    await box.writes("hello", { from: LIA });
    await box.writes("parar", { from: LIA });
    expect([box.texts(), box.notices, box.standing(LIA).asked]).toEqual([["hello", "parar"], [], null]);
    expect(asked).toHaveBeenCalledWith(expect.any(String), "orders", "p_lia", "parar");
    meant = null;
    await box.writes("parar", { from: LIA });
    expect([box.texts(), box.notices, box.standing(LIA).asked]).toEqual([["hello", "parar"], ["stopped"], Date.now()]);
  });

  it("is the answer when the bot's question has it, and they are told how to ask for no more", async () => {
    const box = fixture({ meant: () => "answer" });
    await box.writes("parar", { from: LIA });
    expect([box.texts(), box.notices, box.standing(LIA).asked]).toEqual([["parar"], ["chosen"], null]);
  });

  it("means one thing alone from someone outside", async () => {
    const meant = vi.fn(() => "work" as const), box = fixture({ meant });
    await box.writes("parar");
    expect([meant.mock.calls, box.texts(), box.notices]).toEqual([[], [], ["stopped"]]);
  });
});

describe("someone an admin blocked", () => {
  it("is let go without a word, and so is who has their phone now and is not named by the service", async () => {
    const box = fixture(), phone = "+5511987654321", heir: Sender = { id: "day-9", passing: true, phone };
    await box.writes("hello", { from: { ...EVE, phone } });
    box.blocks.block("c", box.contactOf(EVE), "admin", "p_admin");
    for (const from of [{ ...EVE, phone }, heir]) for (const text of ["let me in", "stop"]) await box.writes(text, { from });
    expect([box.texts(), box.notices, box.ended, box.waiting()], "Security: nothing tells them apart").toEqual([["hello"], [], [], 0]);
  });

  it("opens no turn, is told nothing and brings no code, and what was fetched for them goes", async () => {
    const box = fixture();
    await box.writes("hello");
    box.brought.mockClear();
    box.blocks.block("c", box.contactOf(EVE), "admin", "p_admin");
    await box.writes("123456");
    await box.writes("parar");
    await box.writes("voltar");
    expect([box.texts(), box.notices, box.brought.mock.calls, box.waiting()]).toEqual([["hello"], [], [], 0]);
    expect(box.unwanted).toHaveBeenCalledTimes(3);
    expect(box.standing()).toEqual({ asked: null, admin: true });
  });

  it("keeps their own request for when the block is lifted", async () => {
    const box = fixture();
    await box.writes("hello");
    box.blocks.block("c", box.contactOf(EVE), "admin", "p_admin");
    await box.writes("parar");
    box.blocks.unblock("c", box.contactOf(EVE), "admin");
    expect(box.standing()).toEqual({ asked: Date.now(), admin: false });
  });
});

describe("someone who blocks the bot on the service", () => {
  const blocked = (from: Sender = EVE, channel = "c") => ({ channel, news: { is: "blocked" as const, id: `b${++ids}`, at: Date.now() - 7_000, conversation: { id: `v-${from.id}`, kind: "direct" as const }, from } });

  it("asked for no more, on every channel of the organization there, with their work ended and nothing said to them", async () => {
    const box = fixture(), now = Date.now();
    await box.writes("hello");
    await box.writes("hello", { channel: "d" });
    const { channel, news } = blocked();
    await box.intake.receive(channel, news);
    expect([box.standing(), box.standing(EVE, "d")]).toEqual([{ asked: now, admin: false }, { asked: now, admin: false }]);
    expect([box.ended, box.notices, box.waiting()]).toEqual([[["c", box.contactOf(EVE)]], [], 0]);
  });

  it("is answered when they write again, and is written to only after \"return\"", async () => {
    const box = fixture();
    await box.writes("hello");
    await box.intake.receive("c", blocked().news);
    await box.settle(5_000);
    await box.writes("I unblocked you");
    expect([box.texts(), box.standing().asked !== null]).toEqual([["hello", "I unblocked you"], true]);
    await box.writes("voltar");
    expect(box.standing().asked).toBeNull();
  });

  it("leaves nothing where they never wrote, and has no work ended where an admin had blocked them", async () => {
    const box = fixture();
    await box.intake.receive("c", blocked().news);
    expect(box.store.db.prepare("SELECT count(*) AS n FROM conversations").get()!.n).toBe(0);
    await box.writes("hello");
    expect(box.wished).toEqual([]);
    box.blocks.block("c", box.contactOf(EVE), "admin", "boss");
    await box.intake.receive("c", blocked().news);
    expect([box.ended, box.standing().asked !== null, box.wished]).toEqual([[], true, ["asked"]]);
  });

  /** Eve's words wait behind someone else's conversation, and she blocks the bot before they are looked at. */
  async function queued(box: ReturnType<typeof fixture>, text: string) {
    const said = (from: Sender) => ({ is: "message" as const, id: `q${++ids}`, at: Date.now(), conversation: { id: `v-${from.id}`, kind: "direct" as const }, from, text, forwarded: false, mentioned: false, ownNumber: false });
    await box.intake.receive("c", said({ id: "ana" }));
    await box.intake.receive("c", said(EVE));
    vi.setSystemTime(Date.now() + 1_000);
    await box.intake.receive("c", blocked().news);
    await box.settle(5_000);
  }

  it("is not let in again by a \"return\" sent before they blocked and looked at after", async () => {
    const box = fixture();
    await box.writes("hello");
    await box.writes("parar");
    await queued(box, "voltar");
    expect(box.standing().asked).not.toBeNull();
    expect([box.notices.filter((what) => what === "returned").length, box.waiting()]).toEqual([0, 0]);
  });

  it("has what they wrote before blocking, and still waited, given to no bot", async () => {
    const box = fixture();
    await box.writes("hello");
    await queued(box, "are you there?");
    // The other person's is delivered; theirs is not.
    expect([box.delivered.length, box.waiting(), box.unwanted.mock.calls.length]).toEqual([2, 0, 1]);
  });

  it("has what a bot passed on of before they blocked, and still waited, given to no bot", async () => {
    const box = fixture();
    await box.writes("hello");
    const [{ conversation, messages }] = box.delivered as [Received];
    createOwners(box.store).move({ conversation, from: "orders", to: "other", by: "person", passed: [{ key: messages[0]!.key, what: "message", by: "orders", text: "hello" }] });
    vi.setSystemTime(Date.now() + 1_000);
    await box.intake.receive("c", blocked().news);
    box.intake.resume();
    await box.settle(5_000);
    expect([box.delivered.length, box.waiting()]).toEqual([1, 0]);
  });

  it("has a change of theirs that still waited shown to no bot", async () => {
    // Only the bot that has the conversation is shown a change.
    const box = fixture({ attends: () => ({ bot: "orders", link: "l1", by: "owner", as: "contact" }) });
    await box.writes("hello", { id: "first" });
    const talk = { id: "v-eve", kind: "direct" as const };
    await box.intake.receive("c", { is: "message", id: "a", at: Date.now(), conversation: { id: "v-ana", kind: "direct" }, from: { id: "ana" }, text: "hi", forwarded: false, mentioned: false, ownNumber: false });
    await box.intake.receive("c", { is: "edit", id: "e1", at: Date.now(), conversation: talk, from: EVE, of: "first", text: "changed" });
    vi.setSystemTime(Date.now() + 1_000);
    await box.intake.receive("c", blocked().news);
    await box.settle(5_000);
    expect([box.delivered.flatMap(({ changes }) => changes), box.waiting()]).toEqual([[], 0]);
  });
});
