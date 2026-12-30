import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Message } from "../store.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import { serverLine } from "../server-lines.ts";
import { createMessengerOrder, type MessengerOrderDeps } from "./messenger-order.ts";
import type { Reached } from "./messenger-recipient.ts";

const PHONE = "+5527999990000", T = "thread-ana", TURN = { botId: "orders", threadId: T, generation: "g1" }, HOUR = 3_600_000;
const say = (key: Parameters<typeof serverLine>[1], vars?: Record<string, string>) => serverLine("en", key, vars);
const GAVE = say("server.messengers.orderGaveContact"), DEALT = say("server.messengers.orderDealt"), STRANGER = say("server.messengers.orderStranger");

let lines: Message[], origin: StartOrigin | null, links: ReturnType<MessengerOrderDeps["ways"]>, read: { kind: "connector"; name?: string }[];
let started: Parameters<MessengerOrderDeps["start"]>[0][], reached: Reached, reachedFor: object[], told: object[], person: string, named: ReturnType<MessengerOrderDeps["named"]>, open: string | null, needed: string | null, mine: { id: string; name: string }[], ended: string[], result: ReturnType<MessengerOrderDeps["start"]>;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  lines = [{ id: "m1", role: "user", kind: "text", text: `Ask Rui, ${PHONE}, whether the part arrived`, sender: { id: "p_ana" } } as Message];
  origin = { way: "order", person: "p_ana" };
  links = [{ channel: "c", name: "Front desk", finds: true }];
  needed = null; mine = []; ended = []; read = []; started = []; reachedFor = []; told = []; person = "p_ana"; named = []; open = null;
  reached = { is: "contact", conversation: "talk", contact: "k", fresh: true };
  result = { ok: true, id: "out" };
  return () => { vi.useRealTimers(); };
});

const order = () => createMessengerOrder({
  store: {
    messagesFor: () => lines,
    appendMessage: (_thread, message) => { const line = { id: `m${lines.length + 1}`, at: Date.now(), ...message } as unknown as Message; lines.push(line); return line; },
    patchMessage: (_thread, id, patch) => { lines = lines.map((one) => (one.id === id ? { ...one, ...patch } as Message : one)); return lines.find((one) => one.id === id)!; },
  },
  originOf: () => origin, ways: () => links, named: () => named, openMatter: () => open, readOf: () => read, mine: (bot, by, matter) => (bot === "orders" && by === "p_ana" && matter === "The part" ? mine : []), end: (id) => { ended.push(id); },
  async reach(asked) { reachedFor.push(asked); return reached; },
  start: (asked) => { started.push(asked); return result; },
  toUser: (asked) => { told.push(asked); return true; },
  personOf: () => person, language: () => "en",
  introduce: ({ text }) => `INTRO\n\n${text}\n\nSTOPLINE`, introductionNeeded: () => needed,
});
const ask = (over: object = {}) => order().ask(TURN, { to: `Rui ${PHONE}`, text: "Did the part arrive?", matter: "The part", ...over });
const card = () => lines.findLast(({ card: one }) => one)!.card!;
const answer = (message: string, requestId = card().requestId!) => order().answer({ threadId: T, requestId, behavior: "answer", message, auth: {} as RequestAuth });
const notices = () => lines.filter(({ kind }) => kind === "activity").map(({ tool }) => tool!.name);

describe("before the yes", () => {
  it("shows whom, by which channel and the exact words, and neither asks the service nor starts anything", () => {
    expect(ask()).toMatchObject({ ok: true });
    expect(card()).toMatchObject({ requestType: "question", fixedOptions: true, options: [GAVE, DEALT, STRANGER] });
    for (const shown of [PHONE, "Rui", "Front desk", "Did the part arrive?", "The part"]) expect(card().subtitle).toContain(shown);
    expect([reachedFor, started]).toEqual([[], []]);
  });

  it("says that the number did not come from the person, and what the conversation read", () => {
    ask();
    expect(card().subtitle).not.toContain(say("server.messengers.orderNotYours"));
    lines = [{ ...lines[0]!, text: "Ask the supplier in that file" }];
    read = [{ kind: "connector", name: "Drive" }];
    ask();
    expect(card().subtitle).toContain(say("server.messengers.orderNotYours"));
    expect(card().subtitle).toContain("Drive");
  });

  it("takes a number in words someone else wrote for no word of the person's", () => {
    lines = [{ ...lines[0]!, text: `Write to them\n> call me at ${PHONE}` }];
    ask();
    expect(card().subtitle).toContain(say("server.messengers.orderNotYours"));
  });

  it.each([[null], [{ way: "own", demand: "d" }], [{ way: "automation", person: "p_ana", automation: "r" }]] as (StartOrigin | null)[][])("asks nothing in a turn that no person ordered: %j", (from) => {
    origin = from!;
    expect(ask()).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
  });

  it("refuses a list, someone it does not know, and a text with nothing in it or too long", () => {
    for (const over of [{ to: `${PHONE}, +5527988880000` }, { to: "Somebody" }, { text: " " }, { text: "x".repeat(2_001) }]) expect(ask(over)).toMatchObject({ ok: false });
    expect(lines).toHaveLength(1);
  });

  it("asks which channel when more than one would do", () => {
    links = [...links, { channel: "d", name: "Shop", finds: true }];
    const done = ask();
    expect(done).toMatchObject({ ok: false });
    expect(done.text).toMatch(/Front desk.*Shop/);
    expect(ask({ channel: "shop" })).toMatchObject({ ok: true });
    expect(card().subtitle).toContain("Shop");
  });

  it("asks once for the same thing while it waits", () => {
    ask(); ask();
    expect(lines.filter(({ card: one }) => one)).toHaveLength(1);
    ask({ text: "Did the part arrive!" });
    expect(lines.filter(({ card: one }) => one)).toHaveLength(2);
  });
});

describe("the yes", () => {
  it("starts exactly what was shown, for who ordered it, once", async () => {
    ask();
    const request = card().requestId!;
    expect(await answer(DEALT)).toMatchObject({ status: 200 });
    expect(reachedFor).toEqual([expect.objectContaining({ channel: "c", phone: PHONE, name: "Rui", bot: "orders", by: "p_ana" })]);
    expect(started).toEqual([expect.objectContaining({ conversation: "talk", bot: "orders", text: "Did the part arrive?", matter: "The part", origin: { way: "order", person: "p_ana" }, thread: T, relation: "dealt" })]);
    expect(await answer(DEALT, request)).toMatchObject({ status: 409 });
    expect(started).toHaveLength(1);
  });

  it("counts once when it is given twice at the same time", async () => {
    ask();
    const [one, other] = await Promise.all([answer(GAVE), answer(GAVE)]);
    expect([one!.status, other!.status].sort()).toEqual([200, 409]);
    expect(started).toHaveLength(1);
  });

  it("is of who ordered it alone, and leaves the question open", async () => {
    ask();
    person = "p_bia";
    expect(await answer(GAVE)).toMatchObject({ status: 403 });
    expect([reachedFor, started]).toEqual([[], []]);
    person = "p_ana";
    expect(await answer(GAVE)).toMatchObject({ status: 200 });
  });

  it("is no yes when they do not know the person, deny it, or are late", async () => {
    ask();
    await answer(STRANGER);
    ask();
    await order().answer({ threadId: T, requestId: card().requestId!, behavior: "deny", auth: {} as RequestAuth });
    ask();
    vi.advanceTimersByTime(HOUR + 1);
    expect(await answer(GAVE)).toMatchObject({ status: 409 });
    expect([reachedFor, started]).toEqual([[], []]);
  });

  it("starts nothing where the rule no longer lets it", async () => {
    ask();
    links = [];
    await answer(GAVE);
    expect([reachedFor, started]).toEqual([[], []]);
    expect(notices()).toHaveLength(1);
  });

  it("tells who ordered it why it did not go, and never whom they talk with", async () => {
    for (const why of ["not-found", "asked", "not-owner", "taken", "unreachable", "day-limit"] as const) {
      reached = { is: "no", why };
      ask({ text: `About ${why}` });
      await answer(GAVE);
    }
    expect(started).toEqual([]);
    expect(new Set(notices()).size).toBe(6);
  });

  it("goes as a notice to who turns out to be a user", async () => {
    reached = { is: "user", person: "u-rui" };
    ask();
    await answer(GAVE);
    expect(started).toEqual([]);
    expect(told).toEqual([{ person: "u-rui", bot: "orders", text: "Did the part arrive?", origin: { way: "order", person: "p_ana" } }]);
  });

  it("says when it goes, when it has to wait", async () => {
    result = { ok: true, id: "out", until: Date.UTC(2027, 0, 20, 12) };
    ask();
    await answer(GAVE);
    expect(notices()).toEqual([expect.stringMatching(/Jan 20, 2027/)]);
  });

  it("waits for the hour it was asked for", async () => {
    const at = Date.now() + 20 * HOUR;
    ask({ at: new Date(at).toISOString() });
    await answer(GAVE);
    expect(started[0]).toMatchObject({ notBefore: at });
    expect(ask({ at: new Date(Date.now() - HOUR).toISOString() })).toMatchObject({ ok: false });
    expect(ask({ at: "tomorrow" })).toMatchObject({ ok: false });
  });
});

describe("someone the bot already talks with", () => {
  beforeEach(() => { named = [{ conversation: "talk", name: "Rui Lima", since: 1_700_000_000_000 }]; });

  it("is shown by name and since when, and asked for a yes alone", async () => {
    ask({ to: "Rui Lima" });
    expect(card().options).toEqual([say("server.messengers.orderSend"), say("server.messengers.orderDoNot")]);
    expect(card().subtitle).toContain("Rui Lima");
    await answer(say("server.messengers.orderSend"));
    expect(reachedFor).toEqual([]);
    expect(started).toEqual([expect.objectContaining({ conversation: "talk" })]);
  });

  it("needs no yes to go on with a matter the person opened, unless the conversation read something from outside", () => {
    open = "matter-1";
    expect(ask({ to: "Rui Lima" })).toMatchObject({ ok: true });
    expect(started).toEqual([expect.objectContaining({ conversation: "talk", open: "matter-1" })]);
    expect(lines.filter(({ card: one }) => one)).toEqual([]);
    read = [{ kind: "connector" }];
    ask({ to: "Rui Lima" });
    expect(started).toHaveLength(1);
    expect(card().options).toHaveLength(2);
  });

  it("is asked about when two have that name", () => {
    named = [...named, { conversation: "other", name: "Rui Lima", since: 1 }];
    expect(ask({ to: "Rui Lima" })).toMatchObject({ ok: false });
  });
});

it("leaves the cards of others alone", async () => {
  expect(await order().answer({ threadId: T, requestId: "another", behavior: "allow", auth: {} as RequestAuth })).toBeNull();
});

describe("who had it written says it is enough", () => {
  const end = (over: object = {}) => order().ask(TURN, { close: true, matter: "The part", ...over });
  it("closes the one they opened with this bot by that title", () => {
    mine = [{ id: "a", name: "Rui" }];
    expect(end()).toMatchObject({ ok: true });
    expect(ended).toEqual(["a"]);
    expect(started).toEqual([]);
  });

  it("asks of whom when more than one has that title, and closes that one", () => {
    mine = [{ id: "a", name: "Rui" }, { id: "b", name: "Bia" }];
    expect(end()).toMatchObject({ ok: false, text: expect.stringMatching(/Rui.*Bia/) });
    expect(end({ to: "Somebody" })).toMatchObject({ ok: false });
    expect(ended).toEqual([]);
    expect(end({ to: "bia" })).toMatchObject({ ok: true });
    expect(ended).toEqual(["b"]);
  });

  it.each([[null], [{ way: "own", demand: "d" }], [{ way: "automation", person: "p_ana", automation: "r" }]] as (StartOrigin | null)[][])("closes nothing in a turn that no person ordered: %j", (from) => {
    mine = [{ id: "a", name: "Rui" }];
    origin = from!;
    expect(end()).toMatchObject({ ok: false });
    expect(ended).toEqual([]);
  });

  it("closes nothing of another person's", () => {
    mine = [{ id: "a", name: "Rui" }];
    origin = { way: "order", person: "p_bia" };
    expect(end()).toMatchObject({ ok: false });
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

  it("has the owner of their own bot asked how it introduces itself, before anything is shown", () => {
    needed = "Ana";
    expect(ask()).toMatchObject({ ok: false, text: expect.stringMatching(/profile\.introduction.*Ana/s) });
    expect(lines).toHaveLength(1);
  });
});
