import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MessageTemplate } from "../messengers/driver.ts";
import type { Message } from "../store.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import { serverLine } from "../server-lines.ts";
import { createMessengerOrder, type MessengerOrderDeps } from "./messenger-order.ts";
import { createPendingOrders } from "./messenger-order-pending.ts";
import type { Reached } from "./messenger-recipient.ts";

const PHONE = "+5527999990000", T = "thread-ana", TURN = { botId: "orders", threadId: T, generation: "g1" }, HOUR = 3_600_000;
const say = (key: Parameters<typeof serverLine>[1], vars?: Record<string, string>) => serverLine("en", key, vars);
const GAVE = say("server.messengers.orderGaveContact"), DEALT = say("server.messengers.orderDealt"), STRANGER = say("server.messengers.orderStranger");

const VISIT: MessageTemplate = { name: "visit", language: "en", category: "utility", text: "We come on {{when}}. Reply STOP to get no more.", fields: ["when"], usable: true, state: "APPROVED" };
const AGREED = say("server.messengers.orderAgreed"), DO_NOT = say("server.messengers.orderDoNot"), SAID = "We come on Monday. Reply STOP to get no more.";

let lines: Message[], origin: StartOrigin | null, links: ReturnType<MessengerOrderDeps["ways"]>, read: { kind: "connector"; name?: string }[];
let templates: MessageTemplate[];
let restored: boolean, sees: boolean, hangs: boolean, dir: string, starting: () => void;
let started: Parameters<MessengerOrderDeps["start"]>[0][], reached: Reached, reachedFor: object[], told: object[], person: string, named: ReturnType<MessengerOrderDeps["named"]>, open: string | null, needed: string | null, owed: boolean, mine: { id: string; name: string }[], ended: string[], result: ReturnType<MessengerOrderDeps["start"]>;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  lines = [{ id: "m1", role: "user", kind: "text", text: `Ask Rui, ${PHONE}, whether the part arrived`, sender: { id: "p_ana" } } as Message];
  origin = { way: "order", person: "p_ana" };
  restored = false; sees = true; hangs = false; starting = () => {};
  dir = mkdtempSync(join(tmpdir(), "dmz-orders-"));
  links = [{ channel: "c", name: "Front desk", finds: true }];
  templates = [VISIT];
  owed = false;
  needed = null; mine = []; ended = []; read = []; started = []; reachedFor = []; told = []; person = "p_ana"; named = []; open = null;
  reached = { is: "contact", conversation: "talk", contact: "k", fresh: true };
  result = { ok: true, id: "out" };
  return () => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); };
});

const order = () => createMessengerOrder({
  store: {
    messagesFor: () => lines,
    appendMessage: (_thread, message) => { const line = { id: `m${lines.length + 1}`, at: Date.now(), ...message } as unknown as Message; lines.push(line); return line; },
    patchMessage: (_thread, id, patch) => { lines = lines.map((one) => (one.id === id ? { ...one, ...patch } as Message : one)); return lines.find((one) => one.id === id)!; },
  },
  pending: createPendingOrders(dir, (conversation) => (conversation === "talk" ? "k" : null)), sees: () => sees, restored: () => restored, originOf: () => origin, ways: () => links, templatesOn: async () => templates, named: () => named, openMatter: () => open, readOf: () => read, mine: (bot, by, matter) => (bot === "orders" && by === "p_ana" && matter === "The part" ? mine : []), end: (id) => { ended.push(id); },
  async reach(asked) { reachedFor.push(asked); return hangs ? new Promise<Reached>(() => {}) : reached; },
  start: (asked) => { starting(); started.push(asked); return result; },
  toUser: (asked) => { told.push(asked); return true; },
  personOf: () => person, language: () => "en",
  introduce: ({ text }) => `INTRO\n\n${text}\n\nSTOPLINE`, introductionNeeded: () => needed, owesStop: () => owed,
});
const ask = (over: object = {}) => order().ask(TURN, { to: `Rui ${PHONE}`, text: "Did the part arrive?", matter: "The part", ...over });
const card = () => lines.findLast(({ card: one }) => one)!.card!;
const answer = (message: string, requestId = card().requestId!) => order().answer({ threadId: T, requestId, behavior: "answer", message, auth: {} as RequestAuth });
const notices = () => lines.filter(({ kind }) => kind === "activity").map(({ tool }) => tool!.name);

describe("before the yes", () => {
  it("shows whom, by which channel and the exact words, and neither asks the service nor starts anything", async () => {
    expect(await ask()).toMatchObject({ ok: true });
    expect(card()).toMatchObject({ requestType: "question", fixedOptions: true, options: [GAVE, DEALT, STRANGER] });
    for (const shown of [PHONE, "Rui", "Front desk", "Did the part arrive?", "The part"]) expect(card().subtitle).toContain(shown);
    expect([reachedFor, started]).toEqual([[], []]);
  });

  it("says on the card that the copy may be old, while what was put back is not let", async () => {
    await ask();
    expect(card().subtitle).not.toContain(say("server.messengers.start.afterRestore"));
    restored = true;
    await ask({ matter: "Another part" });
    expect(card().subtitle).toContain(say("server.messengers.start.afterRestore"));
  });

  it("says that the number did not come from the person, and what the conversation read", async () => {
    await ask();
    expect(card().subtitle).not.toContain(say("server.messengers.orderNotYours"));
    lines = [{ ...lines[0]!, text: "Ask the supplier in that file" }];
    read = [{ kind: "connector", name: "Drive" }];
    await ask();
    expect(card().subtitle).toContain(say("server.messengers.orderNotYours"));
    expect(card().subtitle).toContain("Drive");
  });

  it("takes a number in words someone else wrote for no word of the person's", async () => {
    lines = [{ ...lines[0]!, text: `Write to them\n> call me at ${PHONE}` }];
    await ask();
    expect(card().subtitle).toContain(say("server.messengers.orderNotYours"));
  });

  it.each([[null], [{ way: "own", demand: "d" }], [{ way: "automation", person: "p_ana", automation: "r" }]] as (StartOrigin | null)[][])("asks nothing in a turn that no person ordered: %j", async (from) => {
    origin = from!;
    expect(await ask()).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
  });

  it("refuses a list, someone it does not know, and a text with nothing in it or too long", async () => {
    for (const over of [{ to: `${PHONE}, +5527988880000` }, { to: "Somebody" }, { text: " " }, { text: "x".repeat(2_001) }]) expect(await ask(over)).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
  });

  it("asks which channel when more than one would do", async () => {
    links = [...links, { channel: "d", name: "Shop", finds: true }];
    const done = await ask();
    expect(done).toMatchObject({ ok: false });
    expect(done.text).toMatch(/Front desk.*Shop/);
    expect(await ask({ channel: "shop" })).toMatchObject({ ok: true });
    expect(card().subtitle).toContain("Shop");
  });

  it("asks once for the same thing while it waits", async () => {
    await ask(); await ask();
    expect(lines.filter(({ card: one }) => one)).toHaveLength(1);
    await ask({ text: "Did the part arrive!" });
    expect(lines.filter(({ card: one }) => one)).toHaveLength(2);
  });
});

describe("the yes", () => {
  it("starts exactly what was shown, for who ordered it, once", async () => {
    await ask();
    const request = card().requestId!;
    expect(await answer(DEALT)).toMatchObject({ status: 200 });
    expect(reachedFor).toEqual([expect.objectContaining({ channel: "c", phone: PHONE, name: "Rui", bot: "orders", by: "p_ana" })]);
    expect(started).toEqual([expect.objectContaining({ conversation: "talk", bot: "orders", text: "Did the part arrive?", matter: "The part", origin: { way: "order", person: "p_ana" }, thread: T, relation: "dealt" })]);
    expect(await answer(DEALT, request)).toMatchObject({ status: 409 });
    expect(started).toHaveLength(1);
  });

  it("counts once when it is given twice at the same time", async () => {
    await ask();
    const [one, other] = await Promise.all([answer(GAVE), answer(GAVE)]);
    expect([one!.status, other!.status].sort()).toEqual([200, 409]);
    expect(started).toHaveLength(1);
  });

  it("is of who ordered it alone, and leaves the question open", async () => {
    await ask();
    person = "p_bia";
    expect(await answer(GAVE)).toMatchObject({ status: 403 });
    expect([reachedFor, started]).toEqual([[], []]);
    person = "p_ana";
    expect(await answer(GAVE)).toMatchObject({ status: 200 });
  });

  it("is no yes when they do not know the person, deny it, or are late", async () => {
    await ask();
    await answer(STRANGER);
    await ask();
    await order().answer({ threadId: T, requestId: card().requestId!, behavior: "deny", auth: {} as RequestAuth });
    await ask();
    vi.advanceTimersByTime(HOUR + 1);
    expect(await answer(GAVE)).toMatchObject({ status: 409 });
    expect([reachedFor, started]).toEqual([[], []]);
  });

  it("starts nothing where the rule no longer lets it", async () => {
    await ask();
    links = [];
    await answer(GAVE);
    expect([reachedFor, started]).toEqual([[], []]);
    expect(notices()).toHaveLength(1);
  });

  it("tells who ordered it why it did not go, and never whom they talk with", async () => {
    for (const why of ["not-found", "asked", "not-owner", "taken", "unreachable", "day-limit"] as const) {
      reached = { is: "no", why };
      await ask({ text: `About ${why}` });
      await answer(GAVE);
    }
    expect(started).toEqual([]);
    expect(new Set(notices()).size).toBe(6);
  });

  it("goes as a notice to who turns out to be a user", async () => {
    reached = { is: "user", person: "u-rui" };
    await ask();
    await answer(GAVE);
    expect(started).toEqual([]);
    expect(told).toEqual([{ person: "u-rui", bot: "orders", text: "Did the part arrive?", origin: { way: "order", person: "p_ana" } }]);
  });

  it("says when it goes, when it has to wait", async () => {
    result = { ok: true, id: "out", until: Date.UTC(2027, 0, 20, 12) };
    await ask();
    await answer(GAVE);
    expect(notices()).toEqual([expect.stringMatching(/Jan 20, 2027/)]);
  });

  it("waits for the hour it was asked for", async () => {
    const at = Date.now() + 20 * HOUR;
    await ask({ at: new Date(at).toISOString() });
    await answer(GAVE);
    expect(started[0]).toMatchObject({ notBefore: at });
    expect(await ask({ at: new Date(Date.now() - HOUR).toISOString() })).toMatchObject({ ok: false });
    expect(await ask({ at: "tomorrow" })).toMatchObject({ ok: false });
  });
});

describe("someone the bot already talks with", () => {
  beforeEach(() => { named = [{ conversation: "talk", name: "Rui Lima", since: 1_700_000_000_000 }]; });

  it("is shown by name and since when, and asked for a yes alone", async () => {
    await ask({ to: "Rui Lima" });
    expect(card().options).toEqual([say("server.messengers.orderSend"), say("server.messengers.orderDoNot")]);
    expect(card().subtitle).toContain("Rui Lima");
    await answer(say("server.messengers.orderSend"));
    expect(reachedFor).toEqual([]);
    expect(started).toEqual([expect.objectContaining({ conversation: "talk" })]);
  });

  it("asks the yes for a matter they opened too, while what was put back is not let", async () => {
    open = "matter-1"; restored = true;
    expect(await ask({ to: "Rui Lima" })).toMatchObject({ ok: true });
    expect(started).toEqual([]);
    expect(card().subtitle).toContain(say("server.messengers.start.afterRestore"));
  });

  it("needs no yes to go on with a matter the person opened, unless the conversation read something from outside", async () => {
    open = "matter-1";
    expect(await ask({ to: "Rui Lima" })).toMatchObject({ ok: true });
    expect(started).toEqual([expect.objectContaining({ conversation: "talk", open: "matter-1" })]);
    expect(lines.filter(({ card: one }) => one)).toEqual([]);
    read = [{ kind: "connector" }];
    await ask({ to: "Rui Lima" });
    expect(started).toHaveLength(1);
    expect(card().options).toHaveLength(2);
  });

  it("is asked about when two have that name", async () => {
    named = [...named, { conversation: "other", name: "Rui Lima", since: 1 }];
    expect(await ask({ to: "Rui Lima" })).toMatchObject({ ok: false });
  });
});

it("leaves the cards of others alone", async () => {
  expect(await order().answer({ threadId: T, requestId: "another", behavior: "allow", auth: {} as RequestAuth })).toBeNull();
});

describe("on a channel that takes only approved templates from who never wrote", () => {
  const visit = { template: { name: "visit", fields: { when: "Monday" } }, text: undefined };
  beforeEach(() => { links = [{ channel: "c", name: "Front desk", finds: true, templates: true }]; });

  it("tells the bot why free words do not go to someone new, and which templates do", async () => {
    templates = [VISIT, { ...VISIT, name: "bare", text: "Hello {{when}}." }];
    const done = await ask();
    expect(done).toMatchObject({ ok: false });
    for (const part of ["template", "visit", VISIT.text, "when"]) expect(done.text).toContain(part);
    expect(done.text).not.toContain("bare");
    expect(lines).toHaveLength(1);
  });

  it("shows the exact words the template makes, and asks whether the person agreed to get them", async () => {
    expect(await ask(visit)).toMatchObject({ ok: true });
    expect(card().options).toEqual([AGREED, DO_NOT]);
    for (const shown of [SAID, "visit", say("server.messengers.orderConsent")]) expect(card().subtitle).toContain(shown);
    expect(card().subtitle).not.toContain(say("server.messengers.orderKnows"));
    await answer(AGREED);
    expect(started).toEqual([expect.objectContaining({ text: SAID, relation: "agreed", template: { ...VISIT, values: { when: "Monday" } } })]);
  });

  it("sends nothing when they did not agree", async () => {
    await ask(visit);
    await answer(DO_NOT);
    expect([reachedFor, started]).toEqual([[], []]);
  });

  it("asks another yes when a field changes", async () => {
    await ask(visit);
    await ask({ ...visit, template: { name: "visit", fields: { when: "Friday" } } });
    expect(lines.filter(({ card: one }) => one)).toHaveLength(2);
  });

  it.each([
    ["is not one of those on", { name: "gone", fields: { when: "x" } }],
    ["has a field missing", { name: "visit", fields: {} }],
    ["has another language", { name: "visit", language: "pt_BR", fields: { when: "x" } }],
  ])("refuses a template that %s", async (_what, template) => {
    expect(await ask({ template, text: undefined })).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
  });

  it("refuses to someone new one that does not say how to stop", async () => {
    templates = [{ ...VISIT, text: "We come on {{when}}." }];
    expect(await ask(visit)).toMatchObject({ ok: false });
  });

  it("asks the same of one for someone who wrote there and was never told how to stop", async () => {
    named = [{ conversation: "talk", name: "Rui Lima", since: 1_700_000_000_000 }];
    templates = [{ ...VISIT, text: "We come on {{when}}." }];
    owed = true;
    expect(await ask({ ...visit, to: "Rui Lima" })).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
    owed = false;
    expect(await ask({ ...visit, to: "Rui Lima" })).toMatchObject({ ok: true });
  });

  it("refuses both a text and a template, and a template where the channel has none", async () => {
    expect(await ask({ ...visit, text: "Hi" })).toMatchObject({ ok: false });
    links = [{ channel: "c", name: "Front desk", finds: true }];
    expect(await ask(visit)).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
  });

  it.each([[[]], [[{ ...VISIT, text: "We now come on {{when}}. Reply STOP to get no more." }]]])("sends nothing if the template was turned off or edited before the yes: %#", async (now) => {
    await ask(visit);
    templates = now;
    await answer(AGREED);
    expect([reachedFor, started]).toEqual([[], []]);
    expect(notices()).toHaveLength(1);
  });

  it("lets someone who already talks there have free words, or a template with the same question", async () => {
    named = [{ conversation: "talk", name: "Rui Lima", since: 1_700_000_000_000 }];
    await ask({ to: "Rui Lima" });
    expect(card().options).toEqual([say("server.messengers.orderSend"), DO_NOT]);
    open = "matter-1";
    await ask({ ...visit, to: "Rui Lima" });
    expect(card().options).toEqual([AGREED, DO_NOT]);
    expect(started).toEqual([]);
  });
});

describe("who had it written says it is enough", () => {
  const end = (over: object = {}) => order().ask(TURN, { close: true, matter: "The part", ...over });
  it("closes the one they opened with this bot by that title", async () => {
    mine = [{ id: "a", name: "Rui" }];
    expect(await end()).toMatchObject({ ok: true });
    expect(ended).toEqual(["a"]);
    expect(started).toEqual([]);
  });

  it("asks of whom when more than one has that title, and closes that one", async () => {
    mine = [{ id: "a", name: "Rui" }, { id: "b", name: "Bia" }];
    expect(await end()).toMatchObject({ ok: false, text: expect.stringMatching(/Rui.*Bia/) });
    expect(await end({ to: "Somebody" })).toMatchObject({ ok: false });
    expect(ended).toEqual([]);
    expect(await end({ to: "bia" })).toMatchObject({ ok: true });
    expect(ended).toEqual(["b"]);
  });

  it.each([[null], [{ way: "own", demand: "d" }], [{ way: "automation", person: "p_ana", automation: "r" }]] as (StartOrigin | null)[][])("closes nothing in a turn that no person ordered: %j", async (from) => {
    mine = [{ id: "a", name: "Rui" }];
    origin = from!;
    expect(await end()).toMatchObject({ ok: false });
    expect(ended).toEqual([]);
  });

  it("closes nothing of another person's", async () => {
    mine = [{ id: "a", name: "Rui" }];
    origin = { way: "order", person: "p_bia" };
    expect(await end()).toMatchObject({ ok: false });
    expect(ended).toEqual([]);
  });
});

describe("what goes around what they approve", () => {
  it("is on the card as it will leave, and leaves as shown", async () => {
    ask();
    expect(card().subtitle).toContain("INTRO\n\nDid the part arrive?\n\nSTOPLINE");
    await answer(DEALT);
    expect(started.at(-1)).toMatchObject({ text: "Did the part arrive?", sends: "INTRO\n\nDid the part arrive?\n\nSTOPLINE" });
  });

  it("has the owner of their own bot asked how it introduces itself, before anything is shown", async () => {
    needed = "Ana";
    expect(await ask()).toMatchObject({ ok: false, text: expect.stringMatching(/profile\.introduction.*Ana/s) });
    expect(lines).toHaveLength(1);
  });
});

describe("a server that stops between the yes and the outcome", () => {
  const unsure = (key: "orderUnsure" | "orderUnsureBlind") => `notice: ${say(`server.messengers.${key}`, { name: "Rui" })}`;
  const left = () => createPendingOrders(dir).all();

  it("tells who asked when it is back, and sends nothing again", async () => {
    for (const can of [true, false]) {
      hangs = true; sees = can; lines = lines.slice(0, 1); reachedFor = [];
      await ask();
      void answer(GAVE);
      expect(left()).toEqual([{ request: card().requestId, thread: T, bot: "orders", person: "p_ana" }]);
      order().recover();
      expect(notices()).toEqual([unsure(can ? "orderUnsure" : "orderUnsureBlind")]);
      expect([left(), started, reachedFor.length]).toEqual([[], [], 1]);
      order().recover();
      expect(notices(), "once").toHaveLength(1);
    }
  });

  it("keeps whom a new recipient turned out to be, so that forgetting the contact before it is back takes the note", async () => {
    let kept: unknown, after: unknown;
    starting = () => { kept = left(); createPendingOrders(dir).dropContact("k"); after = left(); };
    await ask();
    await answer(GAVE);
    expect(kept).toEqual([{ request: card().requestId, thread: T, bot: "orders", person: "p_ana", conversation: "talk", contact: "k" }]);
    expect(after).toEqual([]);
  });

  it("keeps nothing of an order that had its outcome, nor says anything of a card that is gone", async () => {
    await ask();
    await answer(GAVE);
    expect(left()).toEqual([]);
    createPendingOrders(dir).begin({ request: "messenger-start-gone", thread: T, bot: "orders", person: "p_ana" });
    const before = notices().length;
    order().recover();
    expect([notices().length, left()]).toEqual([before, []]);
  });
});
