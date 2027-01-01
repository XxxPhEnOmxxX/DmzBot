import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StartRule } from "../../shared/messengers.ts";
import type { MessengerChannel } from "../identity/messengers.ts";
import { createBlocks } from "./blocks.ts";
import { openMessengers } from "./db.ts";
import type { MessageTemplate, MessengerAbilities, MessengerConnection, Outgoing, Sent } from "./driver.ts";
import { createGate } from "./gate.ts";
import { createMessengerNotify } from "../host/messenger-notify.ts";
import { createIntroduction, type Introduce } from "./introduction.ts";
import { createOutbox, type Outcome } from "./outbox.ts";
import type { StartOrigin } from "./start-rule.ts";
import { createStartLimits, createStarts, type StartRequest } from "./starts.ts";
import { testLink } from "./testing/link.ts";
import { PROFILES } from "./testing/profiles.ts";
import { createWho } from "./who.ts";
import "../server-line-packs.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Ten in the morning, where the server is. */
const TEN = new Date(2027, 0, 12, 10).getTime();
const ORDER: StartOrigin = { way: "order", person: "p_ana" }, AUTOMATION: StartOrigin = { way: "automation", person: "p_ana", automation: "r1" }, OWN: StartOrigin = { way: "own", demand: "d1" };
const ALL: StartRule = { ways: ["order", "automation", "own"], orders: "users", perDay: 20 };

const ends: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: TEN }); });
afterEach(() => { for (const end of ends.splice(0)) end(); vi.useRealTimers(); });

function fixture({ perDay = 1_000, can = PROFILES.free as MessengerAbilities } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-starts-"));
  let store = openMessengers(dir), messages = 0;
  const now = { linked: new Set<string>(), restored: false, keeps: true, uses: true, audit: true, crash: "", intro: (text: string, _asked?: Parameters<Introduce>[0]) => text };
  const link = testLink({ id: "l1", permissions: ["reply-direct", "start-user", "write-contact"], start: { ...ALL, perDay } });
  const audit: object[] = [], told: string[] = [], sent: Outgoing[] = [], answers: Sent[] = [], outcomes: Outcome[] = [];
  const connection = { send: async (message: Outgoing) => { sent.push(message); return answers.shift() ?? { is: "sent", id: `s${++messages}` }; } } as unknown as MessengerConnection;
  const personOf = (_channel: string, _space: string, ref: string) => [...now.linked].find((id) => store.refOf("one", id) === ref) ?? null;
  const make = () => {
    const service = () => ({ space: "one", can }), messengers = { channel: () => ({ id: "c", name: "Front desk", on: true } as MessengerChannel), linkFor: () => link };
    const limits = createStartLimits({ store, restored: () => now.restored });
    const gate = createGate({ store, blocks: createBlocks(store, () => "org/one"), service, messengers, accountBefore: () => false, personOf, uses: () => now.uses, startWaits: limits.waits });
    const outbox = createOutbox({ store, gate, service, connectionOf: () => connection, signatureOf: () => null, webOf: () => null, language: () => "en", fileOf: () => null, log: () => {} });
    outbox.onOutcome((one) => { outcomes.push(one); });
    const starts = createStarts({
      store, limits, gate, service, enqueue: outbox.enqueue, join: outbox.join, onOutcome: outbox.onOutcome, keeps: () => now.keeps, introduce: (asked) => now.intro(asked.text, asked),
      record: (entry) => { if (!now.audit) throw new Error("no audit"); audit.push(entry); }, stopped: (one) => { told.push(one.id); },
    });
    return { limits, outbox, starts };
  };
  let made = make();
  ends.push(() => { void made.outbox.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const conversations = new Map<string, string>();
  const who = () => createWho({ store, spaceOf: () => "one", personOf: () => null });
  const place = (id: string, name = id, group = false) => {
    const known = conversations.get(id);
    if (known) return known;
    const conversation = who().conversationOf("c", { is: "delete", of: "x", id: "n", at: 1, conversation: { id: `v-${id}`, kind: group ? "group" : "direct" }, from: { id, name } });
    store.db.exec("UPDATE contacts SET last_at = NULL WHERE last_at = 1");
    conversations.set(id, conversation);
    return conversation;
  };
  const wrote = (id: string) => {
    const conversation = place(id);
    store.db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES (?, ?, 1, ?)").run(conversation, store.refOf("in", `${id}${++messages}`), Date.now());
    store.db.prepare("UPDATE contacts SET last_at = ? WHERE id = (SELECT contact FROM conversations WHERE id = ?)").run(Date.now(), conversation);
  };
  const matter = (id: string, of: string) => {
    store.db.prepare("INSERT OR IGNORE INTO matters (id, conversation, bot, way, sealed, opened_at, spoke_at) VALUES (?, ?, 'orders', 'order', x'00', 1, 1)").run(id, place(of));
    return id;
  };
  return {
    now, link, audit, told, sent, answers, outcomes, place, wrote, matter, dir, get store() { return store; }, get limits() { return made.limits; }, get starts() { return made.starts; }, get outbox() { return made.outbox; },
    /** Known: they wrote once, long ago. */
    known(...ids: string[]) { for (const id of ids) { place(id); store.db.prepare("UPDATE contacts SET last_at = 5 WHERE id = (SELECT contact FROM conversations WHERE id = ?)").run(place(id)); } },
    ask(to: string, more: Partial<StartRequest> = {}) { return made.starts.start({ conversation: place(to), purpose: "to-contact", bot: "orders", origin: ORDER, text: `for ${to} ${sent.length}`, ...more }); },
    texts: () => sent.map(({ text }) => text), whys: () => outcomes.map((one) => one.why ?? one.state), settle: (ms = 0) => vi.advanceTimersByTimeAsync(ms), rows: (table: string) => Number(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n),
    restart() { void made.outbox.close(); store.close(); store = openMessengers(dir); made = make(); made.outbox.resume(); },
    raw: () => readdirSync(dir).filter((file) => file.startsWith("messengers.db")).map((file) => readFileSync(join(dir, file)).toString("latin1")).join(""),
  };
}
type Box = ReturnType<typeof fixture>;
const said = (answer: ReturnType<Box["ask"]>) => (answer.ok ? "yes" : answer.why);

describe("a start", () => {
  it("is written down, then kept with its row of the queue, and leaves", async () => {
    const box = fixture();
    box.known("rui");
    const answer = box.ask("rui", { matter: box.matter("m1", "rui"), text: "Your order is here." });
    expect(answer).toEqual({ ok: true, id: expect.any(String) });
    expect(box.audit).toEqual([{ event: "started", origin: ORDER, channel: "c", bot: "orders", start: expect.any(String), contact: expect.any(String), fresh: false }]);
    const row = box.store.db.prepare("SELECT * FROM starts").get()!;
    expect(row).toMatchObject({ channel: "c", link: "l1", matter: "m1", way: "order", by: "p_ana", out: answer.ok && answer.id, fresh: 0, at: TEN });
    await box.settle();
    expect(box.texts()).toEqual(["Your order is here."]);
    expect(box.audit[1]).toEqual({ event: "settled", channel: "c", bot: "orders", start: row.id, state: "sent" });
  });

  it("asked for days ahead, leaves at its hour, and has a day from then when the service makes it wait", async () => {
    const box = fixture(), at = TEN + 3 * DAY;
    box.known("rui");
    expect(box.ask("rui", { text: "On Friday.", notBefore: at })).toEqual({ ok: true, id: expect.any(String), until: at });
    await box.settle(3 * DAY - MINUTE);
    expect(box.texts()).toEqual([]);
    box.answers.push({ is: "later", afterMs: HOUR, paced: true });
    await box.settle(2 * MINUTE);
    expect([box.texts(), box.outcomes]).toEqual([["On Friday."], []]);
    await box.settle(HOUR);
    expect(box.whys()).toEqual(["sent"]);
  });

  it("is judged by the hour it is for, not by the one it is asked at", async () => {
    const box = fixture();
    box.known("rui");
    const matter = box.matter("m1", "rui");
    expect(said(box.ask("rui", { matter }))).toBe("yes");
    await box.settle(DAY);
    expect(said(box.ask("rui", { matter }))).toBe("yes");
    await box.settle();
    expect(said(box.ask("rui", { matter, again: true }))).toBe("insisting");
    expect(said(box.ask("rui", { matter, again: true, notBefore: Date.now() + 8 * DAY }))).toBe("yes");
  });

  it("does not leave when it cannot be written down", async () => {
    const box = fixture();
    box.now.audit = false;
    expect(() => box.ask("rui")).toThrow("no audit");
    await box.settle(DAY);
    expect([box.rows("starts"), box.rows("outbox"), box.sent]).toEqual([0, 0, []]);
  });

  it("is kept whole or not at all, and never leaves without its line in the audit", async () => {
    const box = fixture();
    box.store.db.exec("CREATE TRIGGER broken BEFORE INSERT ON starts BEGIN SELECT RAISE(ABORT, 'full'); END");
    expect(() => box.ask("rui")).toThrow("full");
    expect(box.rows("outbox")).toBe(0);
    box.restart();
    await box.settle(DAY);
    expect([box.sent, box.audit.length]).toEqual([[], 1]);
  });

  it("is not sent twice by a server that stops after it", async () => {
    const box = fixture();
    box.ask("rui");
    box.restart();
    await box.settle();
    box.restart();
    await box.settle(DAY);
    expect(box.sent).toHaveLength(1);
  });

  it("has a way the rule gives, of an origin the server knows, and by a person who may", () => {
    const box = fixture();
    box.known("rui");
    expect(said(box.ask("rui", { origin: null }))).toBe("no-permission");
    box.link.start = { ...ALL, ways: ["order"], orders: "keepers" };
    expect(said(box.ask("rui", { origin: AUTOMATION }))).toBe("no-permission");
    box.now.keeps = false;
    expect(said(box.ask("rui"))).toBe("no-permission");
    expect([box.audit, box.rows("outbox")]).toEqual([[], 0]);
    box.now.keeps = true;
    expect(said(box.ask("rui"))).toBe("yes");
  });

  it("does not go to a group, nor to who asked for no more, nor to a user who is not linked", () => {
    const box = fixture(), group = box.place("team", "Team", true);
    expect(said(box.starts.start({ conversation: group, purpose: "to-contact", bot: "orders", origin: ORDER, text: "x" }))).toBe("no-permission");
    expect(said(box.ask("rui", { purpose: "notify-user" }))).toBe("not-linked");
    expect(said(box.ask("rui", { purpose: "notify-user", person: "rui" }))).toBe("not-linked");
    box.now.linked.add("rui");
    expect(said(box.ask("rui", { purpose: "notify-user", person: "rui" }))).toBe("yes");
    box.store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/one', ?, 1)").run(box.store.refOf("one", "eve"));
    expect(said(box.ask("eve"))).toBe("asked");
  });

  it("of the bot's own never goes to someone who never wrote, and nobody's does where the service does not let it", () => {
    const box = fixture(), telegram = fixture({ can: PROFILES.replies as MessengerAbilities });
    box.known("rui");
    expect([box.ask("eve", { origin: OWN }), box.ask("rui", { origin: OWN }), box.ask("eve", { origin: AUTOMATION })].map(said)).toEqual(["never-wrote", "yes", "yes"]);
    telegram.known("rui");
    expect([telegram.ask("eve"), telegram.ask("rui")].map(said)).toEqual(["never-wrote", "yes"]);
  });
});

describe("to someone who does not answer", () => {
  it("goes a reminder a day after the first, and no third on the matter", async () => {
    const box = fixture(), matter = box.matter("m1", "rui");
    box.ask("rui", { matter, text: "one" });
    await box.settle();
    expect(said(box.ask("rui", { matter, text: "two" }))).toBe("yes");
    await box.settle(DAY - 1);
    expect(box.texts()).toEqual(["one"]);
    await box.settle(1);
    expect(box.texts()).toEqual(["one", "two"]);
    await box.settle(2 * DAY);
    expect(said(box.ask("rui", { matter }))).toBe("insisting");
    expect(said(box.ask("rui", { matter: box.matter("m2", "rui") })), "another matter").toBe("yes");
  });

  it("counts what waits, and not what did not arrive", async () => {
    const box = fixture(), matter = box.matter("m1", "rui");
    box.answers.push({ is: "refused", why: "gone" });
    box.ask("rui", { matter });
    await box.settle();
    expect(box.whys()).toEqual(["gone"]);
    expect([box.ask("rui", { matter }), box.ask("rui", { matter }), box.ask("rui", { matter })].map(said)).toEqual(["yes", "yes", "insisting"]);
  });

  it("counts one that may have arrived", async () => {
    const box = fixture({ can: { ...PROFILES.free, sameIdOnRetry: false } as MessengerAbilities }), matter = box.matter("m1", "rui");
    box.answers.push({ is: "unknown" });
    box.ask("rui", { matter });
    await box.settle();
    expect(box.whys()).toEqual(["in-doubt"]);
    expect([box.ask("rui", { matter }), box.ask("rui", { matter })].map(said)).toEqual(["yes", "insisting"]);
  });

  it("counts one the service took and did not deliver, from when it left, and puts that on record", async () => {
    const box = fixture(), matter = box.matter("m1", "rui"), first = box.ask("rui", { matter });
    await box.settle();
    const left = () => box.store.db.prepare("SELECT settled_at FROM outbox").get()!.settled_at, at = left();
    await box.settle(60_000);
    box.outbox.notDelivered("c", `${first.ok && first.id}-0`, "held-back");
    expect(box.audit.slice(1)).toMatchObject([{ event: "settled", state: "sent" }, { event: "settled", state: "failed", why: "held-back" }]);
    expect(left()).toBe(at);
    expect([box.ask("rui", { matter }), box.ask("rui", { matter })].map(said)).toEqual(["yes", "insisting"]);
  });

  it("counts one that arrived in part", async () => {
    const box = fixture(), matter = box.matter("m1", "rui");
    box.answers.push({ is: "sent", id: "first" }, { is: "refused", why: "gone" });
    box.ask("rui", { matter, text: "a".repeat(100_000) });
    await box.settle(MINUTE);
    expect([box.sent.length, box.whys()]).toEqual([2, ["gone"]]);
    expect([box.ask("rui", { matter }), box.ask("rui", { matter })].map(said)).toEqual(["yes", "insisting"]);
  });

  it("goes no fifth in thirty days, whatever the matter and whoever starts it", async () => {
    const box = fixture();
    box.known("rui");
    for (const [n, origin] of [ORDER, AUTOMATION, OWN, ORDER].entries()) { expect(said(box.ask("rui", { matter: box.matter(`m${n}`, "rui"), origin }))).toBe("yes"); await box.settle(DAY); }
    const fifth = { matter: box.matter("m9", "rui") };
    for (const origin of [ORDER, AUTOMATION, OWN]) expect(box.ask("rui", { ...fifth, origin })).toEqual({ ok: false, why: "insisting", at: expect.any(Number) });
    box.restart();
    expect(said(box.ask("rui", fifth))).toBe("insisting");
    await box.settle(26 * DAY);
    expect(said(box.ask("rui", fifth))).toBe("yes");
  });

  it("starts over when they answer", async () => {
    const box = fixture(), matter = box.matter("m1", "rui");
    box.ask("rui", { matter }); await box.settle(DAY); box.ask("rui", { matter }); await box.settle(DAY);
    expect(said(box.ask("rui", { matter }))).toBe("insisting");
    box.wrote("rui");
    await box.settle(1);
    expect(said(box.ask("rui", { matter, text: "at once" }))).toBe("yes");
    await box.settle();
    expect(box.texts()).toContain("at once");
  });

  it.each([
    ["in a group", "UPDATE contacts SET last_at = 1 + (SELECT max(settled_at) FROM outbox)"],
    ["by a service whose clock is behind", `INSERT INTO inbox (conversation, ref, at, received_at) SELECT id, '${"x".repeat(43)}', 1, 1 + (SELECT max(settled_at) FROM outbox) FROM conversations`],
  ])("starts over when they answer %s", async (_where, answer) => {
    const box = fixture(), matter = box.matter("m1", "rui");
    box.ask("rui", { matter }); await box.settle(DAY); box.ask("rui", { matter }); await box.settle(DAY);
    expect(said(box.ask("rui", { matter }))).toBe("insisting");
    box.store.db.exec(answer);
    expect(said(box.ask("rui", { matter }))).toBe("yes");
  });

  it("goes once a week more, for a person alone, with a new yes", async () => {
    const box = fixture(), matter = box.matter("m1", "rui"), again = { matter, again: true as const };
    box.known("rui");
    box.ask("rui", { matter }); await box.settle(DAY); box.ask("rui", { matter }); await box.settle(5 * DAY);
    expect(box.ask("rui", again)).toEqual({ ok: false, why: "insisting", at: TEN + 8 * DAY });
    await box.settle(2 * DAY);
    expect(said(box.ask("rui", { matter }))).toBe("insisting");
    expect(said(box.ask("rui", { ...again, origin: AUTOMATION }))).toBe("insisting");
    expect(said(box.ask("rui", again))).toBe("yes");
    await box.settle();
    expect(box.sent).toHaveLength(3);
    expect(said(box.ask("rui", again))).toBe("insisting");
  });

  it("goes a notice to a user as many times as there is one to give", async () => {
    const box = fixture({ perDay: 1 });
    box.now.linked.add("rui");
    for (let n = 0; n < 6; n += 1) expect(said(box.ask("rui", { purpose: "notify-user", person: "rui", origin: AUTOMATION, text: "same" }))).toBe("yes");
    await box.settle();
    expect(box.sent).toHaveLength(6);
    expect(said(box.ask("eve")), "nor do they use up the day of those from outside").toBe("yes");
  });
});

describe("the hours", () => {
  it.each([[AUTOMATION, 19, 59, true], [AUTOMATION, 20, 0, false], [AUTOMATION, 7, 59, false], [AUTOMATION, 8, 0, true], [OWN, 20, 0, false], [ORDER, 23, 0, true]] as const)("%j at %i:%i", async (origin, hour, minute, goes) => {
    const at = new Date(2027, 0, 12, hour, minute).getTime();
    vi.setSystemTime(at);
    const box = fixture();
    box.known("rui");
    expect(said(box.ask("rui", { origin }))).toBe("yes");
    await box.settle();
    expect(box.sent).toHaveLength(goes ? 1 : 0);
    const eight = new Date(2027, 0, hour < 8 ? 12 : 13, 8).getTime();
    await box.settle(eight - at - 1);
    expect(box.sent).toHaveLength(goes ? 1 : 0);
    await box.settle(1);
    expect(box.sent).toHaveLength(1);
  });

  it("goes on to its end once a part of it left", async () => {
    vi.setSystemTime(new Date(2027, 0, 12, 19, 59));
    const box = fixture();
    box.answers.push({ is: "sent", id: "first" }, { is: "later", afterMs: 5 * MINUTE });
    box.ask("rui", { origin: AUTOMATION, text: "a".repeat(100_000) });
    await box.settle(10 * MINUTE);
    expect([box.sent.length, box.whys()]).toEqual([3, ["sent"]]);
  });

  it("does not hold a notice to a user, nor an answer behind what waits", async () => {
    vi.setSystemTime(new Date(2027, 0, 12, 22));
    const box = fixture();
    box.now.linked.add("rui");
    box.wrote("eve");
    box.store.db.exec("UPDATE conversations SET owner = 'orders'");
    box.ask("rui", { purpose: "notify-user", person: "rui", origin: AUTOMATION, text: "notice" });
    box.ask("eve", { origin: AUTOMATION, text: "waits" });
    await box.settle(MINUTE);
    box.outbox.enqueue({ conversation: box.place("eve"), purpose: "reply", bot: "orders", text: "answer" });
    await box.settle(MINUTE);
    expect(box.texts()).toEqual(["notice", "answer"]);
  });

  it("is refused at once when its hour is over a day away, saying when", () => {
    vi.setSystemTime(new Date(2027, 0, 12, 21));
    const box = fixture(), ask = { matter: box.matter("m1", "rui"), origin: AUTOMATION };
    expect(said(box.ask("rui", ask))).toBe("yes");
    expect(box.ask("rui", ask)).toEqual({ ok: false, why: "reminder", at: new Date(2027, 0, 14, 8).getTime() });
  });
});

describe("the day of a link", () => {
  it("has so many people from outside, each once, and the next waits for the first to be a day old", async () => {
    const box = fixture({ perDay: 2 });
    for (const id of ["a", "b"]) { expect(said(box.ask(id, { matter: box.matter(`m-${id}`, id) }))).toBe("yes"); await box.settle(HOUR); }
    expect(box.limits.today("l1")).toBe(2);
    expect(said(box.ask("a", { matter: box.matter("m-a2", "a") })), "someone of today's").toBe("yes");
    expect(said(box.ask("c"))).toBe("yes");
    box.restart();
    await box.settle(HOUR);
    expect(box.sent).toHaveLength(3);
    await box.settle(DAY);
    expect(box.sent).toHaveLength(4);
  });

  it("does not count a user it gives a notice to", async () => {
    const box = fixture({ perDay: 1 });
    box.now.linked.add("rui");
    box.ask("rui", { purpose: "notify-user", person: "rui", text: "notice" });
    box.ask("eve", { text: "first from outside" });
    await box.settle();
    expect([box.texts(), box.limits.today("l1")]).toEqual([["notice", "first from outside"], 1]);
  });

  it("keeps waiting no more than fit in the next, and goes by the limit as it is when they leave", async () => {
    const box = fixture({ perDay: 1 });
    expect(["a", "b", "c"].map((id) => said(box.ask(id)))).toEqual(["yes", "yes", "day-limit"]);
    box.link.start = { ...ALL, perDay: 5 };
    await box.settle(DAY);
    expect(box.sent).toHaveLength(2);
  });
});

describe("the same text to many who never wrote", () => {
  const six = ["Ana", "Rui", "Eva", "Leo", "Bia", "Ivo"], words = (name: string, n: number) => `Oi ${name}, sua fatura de R$ ${n * 10},00 vence hoje às ${n}h.`;
  const flood = (box: Box) => six.map((name, n) => { box.place(name, name); return said(box.ask(name, { text: words(name, n + 1), matter: box.matter(`m-${name}`, name) })); });

  it("stops the link at the sixth, tells of it once, and holds what waits while answers go", async () => {
    vi.setSystemTime(new Date(2027, 0, 12, 21));
    const box = fixture();
    box.wrote("old");
    box.store.db.exec("UPDATE conversations SET owner = 'orders'");
    box.ask("old", { origin: AUTOMATION, text: "waits for the morning" });
    expect(flood(box)).toEqual(["yes", "yes", "yes", "yes", "yes", "same-text"]);
    expect([box.told, box.limits.held("l1")]).toEqual([["l1"], "same-text"]);
    expect(box.audit.at(-1)).toEqual({ event: "stopped", channel: "c", bot: "orders", link: "l1" });
    expect(said(box.ask("old", { text: "something else" }))).toBe("same-text");
    expect(box.told).toEqual(["l1"]);
    box.outbox.enqueue({ conversation: box.place("old"), purpose: "reply", bot: "orders", text: "answer" });
    await box.settle(12 * HOUR);
    expect(box.texts()).toEqual(["answer"]);
    box.restart();
    await box.settle(HOUR);
    expect(box.texts()).toEqual(["answer"]);
    box.limits.release("l1");
    await box.settle(10 * MINUTE);
    expect(box.texts()).toContain("waits for the morning");
    expect(box.sent).toHaveLength(7);
  });

  it("gives up after a day held, saying why", async () => {
    const box = fixture();
    flood(box);
    await box.settle(DAY + 10 * MINUTE);
    expect(box.whys()).toEqual(Array(5).fill("same-text"));
  });

  it("does not count who wrote, nor the same person twice, nor what is a day old", async () => {
    const box = fixture();
    for (let n = 0; n < 50; n += 1) { box.known(`k${n}`); expect(said(box.ask(`k${n}`, { text: "The shop is closed today." }))).toBe("yes"); }
    for (const name of six.slice(0, 5)) box.ask(name, { text: "one text" });
    expect(said(box.ask("Ana", { text: "one text", matter: box.matter("m2", "Ana") }))).toBe("yes");
    await box.settle(DAY + 1);
    expect(said(box.ask("Ivo", { text: "one text" }))).toBe("yes");
    expect(box.told).toEqual([]);
  });

  it("starts counting again when someone lets the link go on", () => {
    const box = fixture();
    flood(box);
    box.limits.release("l1");
    expect(said(box.ask("Ivo", { text: words("Ivo", 1) }))).toBe("yes");
  });

  it("leaves no text, name or address readable in the database nor in the audit", async () => {
    const box = fixture();
    flood(box);
    await box.settle(MINUTE);
    box.store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    // Three letters turn up by chance in what is sealed.
    for (const kept of [box.raw(), JSON.stringify(box.audit)]) for (const secret of ["fatura", "v-Ana", "v-Rui"]) expect(kept).not.toContain(secret);
    for (const name of six) expect(JSON.stringify(box.audit)).not.toContain(name);
  });
});

describe("after a backup was put back", () => {
  it("only a person's order starts anything, also of what waited, until someone lets it", async () => {
    const box = fixture();
    box.known("rui", "eve", "leo");
    box.ask("rui", { origin: AUTOMATION, text: "waited" });
    box.now.restored = true;
    expect([box.ask("eve", { origin: AUTOMATION }), box.ask("eve", { origin: OWN }), box.ask("leo", { text: "ordered" })].map(said)).toEqual(["restored", "restored", "yes"]);
    box.now.linked.add("eve");
    expect(said(box.ask("eve", { purpose: "notify-user", person: "eve", origin: AUTOMATION }))).toBe("restored");
    await box.settle(HOUR);
    expect(box.texts()).toEqual(["ordered"]);
    box.now.restored = false;
    await box.settle(10 * MINUTE);
    expect(box.texts()).toEqual(["ordered", "waited"]);
  });
});

describe("what tells a user, in their quiet hours", () => {
  const ana = (f: ReturnType<typeof fixture>, text: string, notBefore?: number) => f.ask("ana", { purpose: "notify-user", person: "ana", origin: OWN, text, ...(notBefore === undefined ? {} : { notBefore }) });
  const setup = () => { const f = fixture(); f.known("ana", "bia"); f.now.linked.add("ana"); f.now.linked.add("bia"); return f; };

  it("waits for their end, and goes as one message, each written down", async () => {
    const f = setup(), end = TEN + 2 * HOUR;
    const one = ana(f, "The report is ready.", end), other = ana(f, "The order arrived.", end);
    expect(one).toMatchObject({ ok: true });
    expect(other).toEqual(one);
    expect(f.ask("bia", { purpose: "notify-user", person: "bia", origin: OWN, text: "For Bia.", notBefore: end })).not.toEqual(one);
    await vi.advanceTimersByTimeAsync(2 * HOUR - MINUTE);
    expect(f.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(f.sent.map(({ text }) => text)).toEqual(["The report is ready.\n\nThe order arrived.", "For Bia."]);
    expect(f.audit.filter((entry) => (entry as { event: string }).event === "started")).toHaveLength(3);
    expect(f.audit.filter((entry) => (entry as { event: string }).event === "settled")).toHaveLength(3);
  });

  it("does not join what is already leaving, nor what waits for nothing", async () => {
    const f = setup();
    ana(f, "Now.");
    await vi.advanceTimersByTimeAsync(MINUTE);
    ana(f, "Later.", Date.now() + HOUR);
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    ana(f, "After.");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(f.sent.map(({ text }) => text)).toEqual(["Now.", "Later.", "After."]);
  });

  it("stays when the bot stopped being theirs to use while it waited", async () => {
    const f = setup();
    ana(f, "The report is ready.", TEN + HOUR);
    f.now.uses = false;
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect([f.sent, f.outcomes.map(({ why }) => why)]).toEqual([[], ["no-permission"]]);
    expect(ana(f, "Another.")).toEqual({ ok: false, why: "no-permission" });
  });

  it("stays when they stopped being linked while it waited", async () => {
    const f = setup();
    ana(f, "The report is ready.", TEN + HOUR);
    f.now.linked.delete("ana");
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect([f.sent, f.outcomes.map(({ why }) => why)]).toEqual([[], ["not-linked"]]);
  });
});

describe("what goes around a message to someone outside", () => {
  const texts = (box: ReturnType<typeof fixture>) => box.store.db.prepare("SELECT id, sealed FROM outbox ORDER BY number").all().map((row) => JSON.parse(box.store.open("outgoing", String(row.id), row.sealed as Uint8Array)!.toString("utf8")).text);

  it("is put there by whoever introduces, and the text a person approved goes as it was shown", () => {
    const box = fixture();
    box.known("a", "b");
    box.now.intro = (text) => `HELLO\n\n${text}`;
    expect(box.ask("a", { text: "one" })).toMatchObject({ ok: true });
    expect(box.ask("b", { text: "two", sends: "SHOWN two" })).toMatchObject({ ok: true });
    expect(texts(box)).toEqual(["HELLO\n\none", "SHOWN two"]);
  });

  it("does not make two messages to two strangers differ: what is compared is the bot's own words", () => {
    const box = fixture();
    let many = 0;
    box.now.intro = (text) => `I am ${"abcdefg".charAt(many++)} of the desk ${text}`;
    for (const to of ["a", "b", "c", "d", "e"]) expect(box.ask(to, { text: "same words" }), to).toMatchObject({ ok: true });
    expect(box.ask("f", { text: "same words" })).toMatchObject({ ok: false, why: "same-text" });
  });
});

describe("where the service takes only approved templates from who never heard from them", () => {
  const VISIT: MessageTemplate = { name: "visit", language: "en", category: "utility", text: "We come on {{when}}. Reply STOP to get no more.", fields: ["when"], usable: true, state: "APPROVED" };
  const templates = (can: MessengerAbilities = PROFILES.templates) => fixture({ can });
  const from = (more: Partial<MessageTemplate> = {}, when = "Monday") => ({ template: { ...VISIT, ...more, values: { when } }, text: "not what leaves" });

  it("writes to someone new only by one, and says why not", async () => {
    const box = templates();
    expect(said(box.ask("eve"))).toBe("needs-template");
    expect([box.rows("starts"), box.rows("outbox")]).toEqual([0, 0]);
    expect(said(box.ask("eve", from()))).toBe("yes");
    await box.settle();
    expect(box.sent.map(({ text, template }) => [text, template])).toEqual([[undefined, { name: "visit", language: "en", values: { when: "Monday" } }]]);
  });

  it("goes as the service approved it, with nothing around it", async () => {
    const box = templates();
    let introduced = 0;
    box.now.intro = (text) => { introduced++; return `HELLO\n\n${text}`; };
    expect(said(box.ask("eve", from()))).toBe("yes");
    await box.settle();
    expect([introduced, box.sent.map(({ text, template }) => [text, template?.values])]).toEqual([0, [[undefined, { when: "Monday" }]]]);
  });

  it("takes free words to someone who wrote a while ago", () => {
    const box = templates();
    box.wrote("rui");
    expect(said(box.ask("rui"))).toBe("yes");
  });

  it("does not take one that does not say how to stop to someone new", async () => {
    const box = templates();
    expect(said(box.ask("eve", from({ text: "We come on {{when}}." })))).toBe("no-stop");
    // Who wrote here and was never told how to stop is owed it as much.
    box.known("rui");
    expect(said(box.ask("rui", from({ text: "We come on {{when}}." })))).toBe("no-stop");
    expect(said(box.ask("rui", from()))).toBe("yes");
    // Told only once it left.
    expect(said(box.ask("rui", { ...from({ text: "We come on {{when}}." }), again: true }))).toBe("no-stop");
    await box.settle();
    expect(said(box.ask("rui", { ...from({ text: "We come on {{when}}." }), again: true }))).not.toBe("no-stop");
  });

  it("refuses fields that do not fit, one that is not usable, and any where the service has none", () => {
    const box = templates(), free = fixture();
    for (const given of [from({}, ""), from({}, "a\nb"), from({ usable: "state", state: "PAUSED" })]) expect(said(box.ask("eve", given))).toBe("template");
    free.known("rui");
    expect(said(free.ask("rui", from()))).toBe("template");
    expect([box.rows("outbox"), free.rows("outbox")]).toEqual([0, 0]);
  });

  it("lets a sixth new contact have the same utility template", () => {
    const box = templates();
    expect(["a", "b", "c", "d", "e", "f"].map((to) => said(box.ask(to, from())))).toEqual(Array(6).fill("yes"));
  });

  it.each(["marketing", "MARKETING", "something-new"])("stops the link at the sixth of the same %s template, whatever its fields say", (category) => {
    const box = templates();
    // Days that share nothing with who gets them: the same words with each name left out would count as one anyway.
    const asked = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, at) => said(box.ask("abcdef"[at]!, { ...from({ category }, day), text: day })));
    expect(asked).toEqual([...Array(5).fill("yes"), "same-text"]);
    expect(box.told).toEqual(["l1"]);
  });

  it("holds a utility one to the people of a day", () => {
    const box = fixture({ can: PROFILES.templates, perDay: 2 });
    for (const to of ["a", "b"]) expect(said(box.ask(to, from()))).toBe("yes");
    expect(box.ask("c", from())).toMatchObject({ ok: true, until: TEN + DAY });
  });
});

describe("what counts as having said who writes and how to stop (2026-12-27-97, P10)", () => {
  function real(box: ReturnType<typeof fixture>): void {
    const introduce = createIntroduction({ db: box.store.db, ownerOf: () => null, channelOwner: () => null, chosen: () => undefined, botName: () => "Sales", personName: () => "Ana", organization: () => "Acme", say: (key) => key.split(".").at(-1)! });
    box.now.intro = (_text, asked) => introduce(asked!);
  }
  const WHOLE = (text: string) => `introOrgFor\n\n${text}\n\nstopLine`;

  it.each([["while the outbox has it", false], ["once the outbox forgot it", true]])("is not what a user was told as a user, %s", async (_when, forgotten) => {
    const box = fixture();
    real(box);
    box.known("rui");
    box.now.linked.add("rui");
    // The way a bot tells a user (host/messenger-notify.ts), which is where an order to a number of theirs ends.
    const notify = createMessengerNotify({ preferred: () => "simulated", quietUntil: () => null, placesOf: () => [box.place("rui")], start: (asked) => box.starts.start(asked), answer: () => { throw new Error("answered"); } });
    expect(notify({ person: { key: "p_rui", id: "rui" }, bot: "orders", origin: ORDER, text: "Yours." })).toEqual({ is: "going" });
    await box.settle(2 * DAY);
    if (forgotten) box.store.db.prepare("DELETE FROM outbox").run();
    box.now.linked.clear();
    box.ask("rui", { text: "Now.", matter: box.matter("m1", "rui") });
    await box.settle();
    expect(box.texts()).toEqual(["Yours.", WHOLE("Now.")]);
  });

  it("is not one that still waits and then fails", async () => {
    const box = fixture();
    real(box);
    box.known("rui");
    box.ask("rui", { text: "Later.", matter: box.matter("m1", "rui"), notBefore: TEN + 5 * HOUR });
    box.ask("rui", { text: "Now.", matter: box.matter("m2", "rui") });
    box.answers.push({ is: "refused", why: "too-large" });
    await box.settle(6 * HOUR);
    expect(box.texts()).toEqual([WHOLE("Later."), WHOLE("Now.")]);
  });

  it("is not one that failed, also once the outbox forgot it", async () => {
    const box = fixture();
    real(box);
    box.known("rui");
    box.answers.push({ is: "refused", why: "too-large" });
    box.ask("rui", { text: "Lost.", matter: box.matter("m1", "rui") });
    await box.settle();
    expect(box.whys()).not.toContain("sent");
    await box.settle(31 * DAY);
    box.store.db.prepare("DELETE FROM outbox").run();
    box.ask("rui", { text: "Now.", matter: box.matter("m2", "rui") });
    await box.settle();
    expect(box.texts().at(-1)).toBe(WHOLE("Now."));
  });

  it("is one that left, also once the outbox forgot it", async () => {
    const box = fixture();
    real(box);
    box.known("rui");
    box.ask("rui", { text: "First.", matter: box.matter("m1", "rui") });
    await box.settle(2 * DAY);
    box.store.db.prepare("DELETE FROM outbox").run();
    box.ask("rui", { text: "Now.", matter: box.matter("m2", "rui") });
    await box.settle();
    expect(box.texts()).toEqual([WHOLE("First."), "Now."]);
  });
});
