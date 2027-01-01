import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WINDOW_HELD_DAYS, type MessengerPermission } from "../../shared/messengers.ts";
import type { MessengerChannel, MessengerLink } from "../identity/messengers.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { MessengerAbilities, MessengerConnection, Outgoing, Sent } from "./driver.ts";
import { createGate } from "./gate.ts";
import { createOutbox, type Outcome, type OutItem } from "./outbox.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";
import { createWho } from "./who.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Noon, where the server is. */
const NOON = new Date(2027, 0, 15, 12).getTime();
const REMINDER = { name: "waits", language: "pt_BR", text: "Something waits for you. Answer to get it." };
const ends: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: NOON }); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

function fixture({ can = PROFILES.templates as MessengerAbilities, permissions = ["reply-direct", "start-user", "write-contact"] as MessengerPermission[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-window-"));
  let store = openMessengers(dir), ids = 0;
  /** They wrote at `at`, by their clock. */
  const wrote = (id: string, at = Date.now()) => createWho({ store, spaceOf: () => "one", personOf: () => null }).conversationOf("c", { is: "message", id: `in${++ids}`, at, conversation: { id: `v-${id}`, kind: "direct" }, from: { id }, text: "hi", forwarded: false, mentioned: false, ownNumber: false });
  const lia = wrote("lia");
  store.db.prepare("UPDATE conversations SET owner = 'orders' WHERE id = ?").run(lia);
  const now = { reminder: REMINDER as typeof REMINDER | null, uses: true, linked: true, off: [] as string[] };
  const link: MessengerLink = testLink({ id: "orders", to: { bot: "orders" }, permissions, default: true, strangers: true });
  const sent: Outgoing[] = [], answers: Sent[] = [], outcomes: Outcome[] = [];
  const connection = { send: async (message: Outgoing) => { sent.push(message); return answers.shift() ?? { is: "sent", id: `s${++ids}` }; } } as unknown as MessengerConnection;
  const messengers = { channel: () => ({ id: "c", on: true } as MessengerChannel), linkFor: () => link };
  let blocks = createBlocks(store, () => "org/one");
  const make = () => {
    blocks = createBlocks(store, () => "org/one");
    const service = () => ({ space: "one", can }), gate = createGate({ startWaits: () => null, uses: () => now.uses, store, blocks, messengers, service, personOf: (_c, _s, ref) => (now.linked && ref === store.refOf("one", "lia") ? "lia" : null), accountBefore: () => false });
    const outbox = createOutbox({ store, gate, service, connectionOf: () => connection, signatureOf: () => "Orders", webOf: () => null, language: () => "en", log: () => {}, fileOf: () => null, reminderOf: async () => now.reminder, mayUse: async (_channel, { name }) => !now.off.includes(name) });
    outbox.onOutcome((one) => { outcomes.push(one); });
    return outbox;
  };
  let outbox = make();
  ends.push(() => { void outbox.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    lia, wrote, now, sent, answers, outcomes,
    get outbox() { return outbox; }, get store() { return store; }, get blocks() { return blocks; },
    send: (text: string, more: Partial<OutItem> = {}) => outbox.enqueue({ conversation: lia, purpose: "reply", bot: "orders", person: "lia", text, ...more }),
    /** They write now, and what waited for that is let go. */
    write(id = "lia") { const conversation = wrote(id); outbox.release(conversation, "window"); },
    settle: (ms = 0) => vi.advanceTimersByTimeAsync(ms),
    restart() { void outbox.close(); store.close(); store = openMessengers(dir); outbox = make(); outbox.resume(); },
    texts: () => sent.map(({ text }) => text), templates: () => sent.flatMap((one) => one.template?.name ?? []),
    whys: () => outcomes.map((one) => one.why ?? one.state),
    sealed: () => Number(store.db.prepare("SELECT count(*) AS n FROM outbox WHERE sealed IS NOT NULL").get()!.n),
  };
}

describe("an answer past the time the service takes free words", () => {
  it("leaves free until a little before the end, and not after", async () => {
    const early = fixture();
    vi.setSystemTime(NOON + 23 * HOUR + 54 * MINUTE);
    early.send("yes");
    await early.settle();
    expect([early.texts(), early.templates()]).toEqual([[expect.stringContaining("yes")], []]);
    const late = fixture();
    vi.setSystemTime(Date.now() + 23 * HOUR + 56 * MINUTE);
    late.send("yes");
    await late.settle();
    expect(late.templates()).toEqual(["waits"]);
    expect(late.texts()).toEqual([undefined]);
  });

  it("counts from when they wrote, not from when it got here", async () => {
    const box = fixture();
    box.wrote("lia", NOON - 2 * DAY);
    box.store.db.prepare("UPDATE conversations SET last_at = ? WHERE id = ?").run(NOON - 2 * DAY, box.lia);
    box.send("yes");
    await box.settle();
    expect(box.templates()).toEqual(["waits"]);
  });

  it("waits, one reminder for all of them, and leaves in order before what is said next once they write", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.send("one"); box.send("two"); box.send("three");
    await box.settle(HOUR);
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]).toMatchObject({ template: { name: "waits", language: "pt_BR", values: {} } });
    // A template goes in place of the text (driver.ts): the official connection refuses one that comes with both.
    expect(box.sent[0]).not.toHaveProperty("text");
    box.restart();
    await box.settle(MINUTE);
    expect(box.sent).toHaveLength(1);
    box.write();
    box.send("four");
    await box.settle();
    expect(box.texts().slice(1).map((text) => text!.replace("*Orders*\n", ""))).toEqual(["one", "two", "three", "four"]);
    expect(box.sealed()).toBe(0);
  });

  it("fails after seven days with nothing from them, and its content is gone", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.send("one");
    await box.settle(WINDOW_HELD_DAYS * DAY - 1);
    expect(box.whys()).toEqual(["sent"]);
    await box.settle(1);
    expect(box.whys()).toEqual(["sent", "window"]);
    expect(box.sealed()).toBe(0);
  });

  it("waits its turn again from when they write, not from before the days it was held", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.send("one", { waitsUntil: Date.now() });
    await box.settle(3 * DAY);
    box.answers.push({ is: "later", paced: true, afterMs: MINUTE });
    box.write();
    await box.settle(2 * MINUTE);
    expect(box.whys()).toEqual(["sent", "sent"]);
    expect(box.texts().at(-1)).toContain("one");
  });

  it("reminds again only of a window that closed after they wrote again", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.send("one");
    await box.settle();
    box.write();
    await box.settle(DAY);
    box.send("two");
    await box.settle();
    expect(box.templates()).toEqual(["waits", "waits"]);
  });

  it("fails at once with no reminder chosen, or with no leave to write to that kind of person", async () => {
    const box = fixture();
    box.now.reminder = null;
    vi.setSystemTime(NOON + DAY);
    box.send("one");
    await box.settle();
    // Nothing waited: it says what is missing, and not that the days went by.
    expect(box.whys()).toEqual(["window-no-reminder"]);
    expect([box.sent.length, box.sealed()]).toEqual([0, 0]);
    const barred = fixture({ permissions: ["reply-direct"] });
    vi.setSystemTime(Date.now() + DAY);
    barred.send("one");
    await barred.settle();
    expect(barred.whys()).toEqual(["window-closed"]);
    expect(barred.sent).toHaveLength(0);
  });

  it("takes the same way when the service says the window is closed and it was not expected", async () => {
    const box = fixture();
    box.answers.push({ is: "refused", why: "window" });
    box.send("one");
    await box.settle(HOUR);
    expect(box.templates()).toEqual(["waits"]);
    expect(box.whys()).toEqual(["sent"]);
    box.write();
    await box.settle();
    expect(box.whys()).toEqual(["sent", "sent"]);
  });

  it("does not loop when the service refuses the reminder for the window too", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.answers.push({ is: "refused", why: "window" });
    box.send("one");
    await box.settle(HOUR);
    expect(box.sent).toHaveLength(1);
    expect(box.whys()).toEqual(["window"]);
  });

  it("is not told to who may use the bot no more", async () => {
    const box = fixture();
    box.now.uses = false;
    await box.settle(DAY);
    box.send("one");
    await box.settle();
    expect([box.whys(), box.sent.length]).toEqual([["window-closed"], 0]);
  });

  it("sends nothing of what waited to who asked for no more meanwhile", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.send("one");
    await box.settle();
    const conversation = box.wrote("lia");
    box.blocks.block("c", String(box.store.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(conversation)!.contact), "asked", null);
    box.outbox.release(conversation, "window");
    await box.settle();
    expect(box.sent).toHaveLength(1);
    expect(box.whys()).toEqual(["sent", "asked"]);
  });

  it("reminds someone outside only by day", async () => {
    const box = fixture(), eve = box.wrote("eve");
    box.store.db.prepare("UPDATE conversations SET owner = 'orders' WHERE id = ?").run(eve);
    vi.setSystemTime(new Date(2027, 0, 16, 23).getTime());
    box.send("one", { conversation: eve, person: undefined });
    await box.settle(HOUR);
    expect(box.sent).toHaveLength(0);
    await box.settle(8 * HOUR);
    expect(box.templates()).toEqual(["waits"]);
  });

  it("does not send the reminder still waiting for the morning to who has written meanwhile", async () => {
    const box = fixture(), eve = box.wrote("eve");
    box.store.db.prepare("UPDATE conversations SET owner = 'orders' WHERE id = ?").run(eve);
    vi.setSystemTime(new Date(2027, 0, 16, 23).getTime());
    box.send("one", { conversation: eve, person: undefined });
    await box.settle(HOUR);
    box.write("eve");
    await box.settle(10 * HOUR);
    expect([box.templates(), box.sent.length]).toEqual([[], 1]);
  });

  it("changes nothing where the service sets no window", async () => {
    const box = fixture({ can: PROFILES.replies });
    await box.settle(5 * DAY);
    box.send("one");
    await box.settle();
    expect([box.templates(), box.sent.length]).toEqual([[], 1]);
  });
});

describe("what a bot starts from a template", () => {
  const TEMPLATE = { name: "visit", language: "en", values: { when: "Monday" } };

  it("leaves past the window with exactly its text, without the signature that would change it", async () => {
    const box = fixture();
    await box.settle(DAY);
    box.outbox.enqueue({ conversation: box.lia, purpose: "reply", bot: "orders", person: "lia", text: "We come on Monday." }, TEMPLATE);
    await box.settle();
    expect(box.sent).toHaveLength(1);
    // The words are the service's own: the template goes alone, so nothing of ours can change them.
    expect(box.sent[0]).toMatchObject({ template: TEMPLATE });
    expect(box.sent[0]).not.toHaveProperty("text");
  });

  it("goes once, however many pieces its words would make", async () => {
    const box = fixture({ can: { ...PROFILES.templates, text: { ...PROFILES.templates.text, max: 20 } } });
    await box.settle(DAY);
    box.outbox.enqueue({ conversation: box.lia, purpose: "reply", bot: "orders", person: "lia", text: "We come on Monday morning. Bring the keys of the building." }, TEMPLATE);
    await box.settle();
    await box.settle(MINUTE);
    expect(box.sent.map(({ template }) => template)).toEqual([TEMPLATE]);
  });

  it("takes no more words into it", async () => {
    const box = fixture();
    const id = box.outbox.enqueue({ conversation: box.lia, purpose: "reply", bot: "orders", person: "lia", text: "We come on Monday.", waitsUntil: NOON + HOUR }, TEMPLATE);
    expect(box.outbox.join(id, "And on Tuesday.")).toBe(false);
  });

  it("does not leave once that template was turned off", async () => {
    const box = fixture();
    box.now.off.push("visit");
    box.outbox.enqueue({ conversation: box.lia, purpose: "reply", bot: "orders", person: "lia", text: "We come on Monday." }, TEMPLATE);
    await box.settle(DAY);
    expect([box.sent, box.whys()]).toEqual([[], ["template"]]);
  });
});

/** What a turn the server woke says to who last wrote by a messenger: an answer to nothing, waiting out their quiet hours. */
describe("an answer to nothing that waits for its hour", () => {
  const woken = (box: ReturnType<typeof fixture>) => box.send("done", { answering: null, unprompted: true, waitsUntil: Date.now() + 8 * HOUR });

  it("leaves at its hour, also after the server restarts", async () => {
    const box = fixture();
    woken(box);
    await box.settle(HOUR);
    box.restart();
    await box.settle(HOUR);
    expect(box.sent).toEqual([]);
    await box.settle(6 * HOUR);
    expect(box.texts()).toEqual([expect.stringContaining("done")]);
  });

  it("holds back no answer to what they write meanwhile", async () => {
    const box = fixture();
    woken(box);
    await box.settle(HOUR);
    box.write();
    box.send("yes");
    await box.settle();
    expect(box.texts()).toEqual([expect.stringContaining("yes")]);
    await box.settle(8 * HOUR);
    expect(box.texts()).toEqual([expect.stringContaining("yes"), expect.stringContaining("done")]);
  });

  it.each<[string, (box: ReturnType<typeof fixture>) => void, string]>([
    ["no longer uses the bot", (box) => { box.now.uses = false; }, "no-permission"],
    ["unlinked the messenger", (box) => { box.now.linked = false; }, "not-linked"],
    ["asked for no more", (box) => { box.blocks.block("c", String(box.store.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(box.lia)!.contact), "asked", null); }, "asked"],
  ])("does not reach who %s before it left", async (_what, happens, why) => {
    const box = fixture();
    woken(box);
    await box.settle(HOUR);
    happens(box);
    await box.settle(8 * HOUR);
    expect([box.sent, box.whys()]).toEqual([[], [why]]);
  });
});
