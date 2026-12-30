import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OptionCardData } from "../../shared/wire.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { createAsks } from "../messengers/asks.ts";
import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import type { Received, ReceivedMessage } from "../messengers/intake.ts";
import type { Outcome, OutItem } from "../messengers/outbox.ts";
import { personKeyOf } from "../person-key.ts";
import "../server-line-packs.ts";
import type { Message } from "../store.ts";
import { createMessengerAsks, waitsNow, type CardAnswer } from "./messenger-asks.ts";

const ANA = personKeyOf("ana"), KEY = "a".repeat(43), OTHER = "b".repeat(43);
const line = (id: string, more: Partial<Message>): Message => ({ id, at: 0, role: "bot", kind: "text", text: id, ...more }) as Message;
const far = (id: string, key = KEY, more: Partial<Message> = {}) => line(id, { role: "user", sendId: messengerSendId(key), sender: { name: "Ana", id: ANA }, ...more });
const web = (id: string) => line(id, { role: "user", sendId: "web-0123456789abcdef", sender: { name: "Ana", id: ANA } });
const approval = (id: string, more: Partial<OptionCardData> = {}) => line(id, { kind: "options", card: { title: "Approval needed", subtitle: `run ${id}`, options: ["Allow", "Deny"], requestType: "permission", tool: "Bash", requestId: `r-${id}`, ...more } });

let dir: string, db: MessengerDb, path: Message[], out: OutItem[], answers: CardAnswer[], refusal: string | null, result: { ok: boolean; status?: number }, sentAt: Map<string, number>, cameAt: number | null, heard: (one: Outcome) => void, publicUrl: string | null, aside: { conversation: string; person: string } | null;
let asks: ReturnType<typeof make>;
const make = () => createMessengerAsks({
  asks: createAsks(db), store: { activePath: () => path, messagesFor: () => path, botByThread: () => ({ id: "bot" }) },
  conversationOf: (key) => ({ [KEY]: "talk", [OTHER]: "elsewhere" })[key] ?? null, personId: (key) => (key === ANA ? "ana" : null),
  alreadyOut: (_thread, message) => out.some(({ from }) => from?.message === message), sentAt: (_thread, message) => sentAt.get(message) ?? null, receivedAt: () => cameAt,
  answeredLine: (_conversation, key) => (key.startsWith("k-") ? key.slice(2) : null),
  enqueue: (item) => { out.push(item); if (item.from) sentAt.set(item.from.message, 100); return "id"; }, onOutcome: (listener) => { heard = listener; return () => {}; },
  aside: () => aside, mayAnswer: () => refusal === null, publicUrl: () => publicUrl, language: () => "en",
  async answer(input) {
    answers.push(input);
    if (result.ok) settle(input.requestId.slice(2));
    return result;
  },
});
const raise = async (...cards: Message[]) => { for (const card of cards) { path.push(card); asks.changed({ type: "message", threadId: "main", message: card }); } await new Promise((resolve) => setImmediate(resolve)); };
const settle = (id: string, more: Partial<OptionCardData> = { answered: "allow" }) => {
  const at = path.findIndex((one) => one.id === id), message = { ...path[at]!, card: { ...path[at]!.card!, ...more } };
  path[at] = message;
  asks.changed({ type: "message.patch", threadId: "main", message });
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
const said = (text: string, more: Partial<ReceivedMessage> = {}): ReceivedMessage => ({ key: "n".repeat(43), at: 200, text, forwarded: false, missed: false, ...more });
const item = (messages: ReceivedMessage[], more: Partial<Received> = {}): Received => ({ channel: "c", conversation: "talk", who: { person: "ana" }, bot: "bot", link: "l", by: "owner", messages, changes: [], ...more });
const texts = () => out.map(({ text }) => text);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-messenger-asks-"));
  db = openMessengers(dir);
  for (const id of ["talk", "elsewhere"]) db.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, last_at) VALUES (?, 'c', ?, 'direct', ?, 1)").run(id, db.refOf("c", id), db.seal("conversation", id, "x"));
  path = [far("q")]; out = []; answers = []; refusal = null; result = { ok: true }; sentAt = new Map(); cameAt = 150; publicUrl = "https://dmz.example.test"; aside = null;
  asks = make();
});
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe("a question of the bot's", () => {
  it("goes to where the last message read came from, with its answers to tap", async () => {
    await raise(approval("a"));
    expect(out).toEqual([{ conversation: "talk", purpose: "question", bot: "bot", person: "ana", answering: KEY, text: expect.stringContaining("run a"), choices: ["Yes", "No"], from: { thread: "main", message: "a" } }]);
  });

  it("answers nothing that was written when its turn was begun by nobody's message, there or on the web", async () => {
    path = [far("q"), line("done", { turnId: "before", turnTerminal: true })];
    await raise(approval("a"));
    refusal = "no";
    await raise(approval("b"));
    expect(out).toHaveLength(2);
    expect(out.map(({ answering }) => answering)).toEqual([null, null]);
  });

  it("asked for in a group goes to the direct conversation of who asked, whatever this one read last, and nowhere without it", async () => {
    const group = (id: string, web = false) => approval(id, { groupRequest: { tool: "save", ...(web ? { web: true as const } : {}) } });
    await raise(group("a"));
    expect(out, "not to where the last message came from").toEqual([]);
    path = [web("w")]; aside = { conversation: "elsewhere", person: "ana" };
    await raise(group("b"));
    expect(out).toEqual([expect.objectContaining({ conversation: "elsewhere", purpose: "question", person: "ana", answering: null, choices: ["Yes", "No"] })]);
    await asks.take(item([said("yes")], { conversation: "elsewhere" }));
    expect(answers).toEqual([expect.objectContaining({ person: "ana", requestId: "r-b", behavior: "allow" })]);
    await raise(group("c", true));
    expect(out.at(-1)!.text, "only on the web").toContain("https://dmz.example.test");
  });

  it("stays on the web when the last message read was written there, or was another bot's", async () => {
    path = [far("q"), web("w")];
    await raise(approval("a"));
    path = [far("q", KEY, { peerAsk: { botId: "b", name: "B" } } as Partial<Message>)];
    await raise(approval("b"));
    expect(out).toEqual([]);
  });

  it("waits for the one before it, and leaves once that is answered there, answered on the web or over", async () => {
    await raise(approval("a"), approval("b"), approval("c"), approval("d"));
    expect(texts()).toHaveLength(1);
    expect(await asks.take(item([said("sim")]))).toBeNull();
    await flush();
    expect(texts().at(-1)).toContain("run b");
    settle("b", { answered: "deny" });
    await flush();
    expect(texts().at(-1)).toContain("run c");
    settle("c", { expired: true });
    await flush();
    expect(texts().at(-1)).toContain("run d");
    expect(texts()).toHaveLength(4);
  });

  it("settled in the same breath is never asked", async () => {
    path.push(approval("a"));
    asks.changed({ type: "message", threadId: "main", message: path[1]! });
    settle("a");
    await flush();
    expect(out).toEqual([]);
  });

  it("that did not leave gives its turn to the next", async () => {
    await raise(approval("a"), approval("b"));
    heard({ id: "id", conversation: "talk", purpose: "question", thread: "main", message: "a", state: "failed", why: "not-owner" });
    await flush();
    expect(texts().at(-1)).toContain("run b");
  });

  it("does not hold the turn of another bot that has the conversation now", async () => {
    await raise(approval("a"));
    asks = make();
    db.db.prepare("UPDATE asks SET bot = 'gone'").run();
    await raise(approval("b"));
    expect(texts().at(-1)).toContain("run b");
  });

  it("keeps its turn over a restart, and leaves if it had not; what was settled meanwhile is over", async () => {
    await raise(approval("a"), approval("b"), approval("c"));
    asks = make();
    asks.resume();
    await flush();
    expect(texts(), "it was asked already").toHaveLength(1);
    for (const id of ["a", "b"]) path = path.map((one) => (one.id === id ? { ...one, card: { ...one.card!, answered: "allow" } } : one));
    asks = make();
    asks.resume();
    await flush();
    expect(texts().at(-1)).toContain("run c");
    expect(await asks.take(item([said("sim")]))).toBeNull();
    expect(answers).toMatchObject([{ requestId: "r-c" }]);
  });
});

describe("what is answered on the web alone", () => {
  it("goes as a link, once, and takes nobody's turn", async () => {
    await raise(approval("a", { requestType: undefined, skillRequest: {} as never }), approval("b"));
    expect(texts()[0]).toContain("https://dmz.example.test");
    expect(out[0]!.choices).toBeUndefined();
    expect(texts()[1]).toContain("run b");
    asks.changed({ type: "message.patch", threadId: "main", message: path[1]! });
    await flush();
    expect(texts()).toHaveLength(2);
  });

  it("is also what this person may not answer from here", async () => {
    refusal = "needs more";
    await raise(approval("a"));
    expect(texts()[0]).toContain("https://dmz.example.test");
    expect(await asks.take(item([said("sim")]))).toMatchObject({ messages: [{ text: "sim" }] });
    expect(answers).toEqual([]);
  });

  it("is also a password, a sign-in or an app the bot waits for", async () => {
    await raise(line("s", { text: "", secret: { label: "Token", provided: false } } as unknown as Partial<Message>));
    expect(texts()[0]).toContain("https://dmz.example.test");
  });

  it("says so without a link where the server has no address", async () => {
    publicUrl = null;
    await raise(approval("a", { requestType: undefined, skillRequest: {} as never }));
    expect(texts()[0]).toMatch(/web/i);
    expect(texts()[0]).not.toContain("null");
  });
});

describe("an answer", () => {
  it("is given for the person who wrote, with the message it came in, and is no message to the bot", async () => {
    await raise(approval("a"));
    expect(await asks.take(item([said("não")]))).toBeNull();
    expect(answers).toEqual([{ person: "ana", threadId: "main", requestId: "r-a", key: "n".repeat(43), behavior: "deny" }]);
  });

  it("with a condition is a message, and the question stays", async () => {
    await raise(approval("a"));
    const one = item([said("sim, mas troca o prazo")]);
    expect(await asks.take(one)).toEqual(one);
    expect(await asks.take(item([said("sim")]))).toBeNull();
  });

  it("takes only its own message out of what came together, and leaves the changes", async () => {
    await raise(approval("a"));
    expect(await asks.take(item([said("sim"), said("and bring the invoice", { key: "z".repeat(43) })]))).toMatchObject({ messages: [{ text: "and bring the invoice" }] });
    await raise(approval("b"));
    expect(await asks.take(item([said("sim")], { changes: [{ of: "x", text: null }] }))).toMatchObject({ messages: [], changes: [{ of: "x" }] });
  });

  it("written before the question was there is not to it", async () => {
    await raise(approval("a"));
    sentAt.set("a", 1100); cameAt = 1200;
    expect(await asks.take(item([said("sim", { at: 999 })]))).not.toBeNull();
    sentAt.clear();
    expect(await asks.take(item([said("sim")])), "it has not left yet").not.toBeNull();
    expect(answers).toEqual([]);
  });

  // WhatsApp and Telegram date to the second, so an answer typed at once is dated before the question left.
  it("dated in the second the question left, and come in after it, is to it", async () => {
    await raise(approval("a"));
    sentAt.set("a", 10_500); cameAt = 10_800;
    expect(await asks.take(item([said("sim", { at: 10_000 })]))).toBeNull();
    expect(answers).toHaveLength(1);
  });

  it("Security: dated in that second and come in before the question left, or dated in the second before, is not to it", async () => {
    await raise(approval("a"));
    sentAt.set("a", 10_500);
    for (const [at, came] of [[10_000, 10_200], [9999, 10_800], [10_000, null]] as const) {
      cameAt = came;
      expect(await asks.take(item([said("sim", { at })])), `${at}, ${came}`).not.toBeNull();
    }
    expect(answers).toEqual([]);
  });

  it("to another message, a tap on an old question included, is not to this one", async () => {
    await raise(approval("a"), approval("b"));
    await asks.take(item([said("sim")]));
    await flush();
    expect(await asks.take(item([said("Yes", { choice: "Yes", replyTo: "k-a" })]))).not.toBeNull();
    expect(await asks.take(item([said("sim", { replyTo: "unknown" })]))).not.toBeNull();
    expect(answers).toHaveLength(1);
    // The phone's own word that it is to this question is worth more than the clocks.
    expect(await asks.take(item([said("Yes", { choice: "Yes", replyTo: "k-b", at: 1 })]))).toBeNull();
    expect(answers).toHaveLength(2);
  });

  it("in another conversation, to another bot or by another person is not to this one", async () => {
    await raise(approval("a"));
    for (const other of [{ conversation: "elsewhere" }, { bot: "second" }, { who: { person: "bia" } }, { who: { contact: "x" } }]) expect(await asks.take(item([said("sim")], other as Partial<Received>))).not.toBeNull();
    expect(answers).toEqual([]);
  });

  it("that comes after someone else's is a message", async () => {
    await raise(approval("a"));
    result = { ok: false, status: 409 };
    vi.spyOn(db.db, "prepare");
    path[1] = { ...path[1]!, card: { ...path[1]!.card!, answered: "deny" } };
    expect(await asks.take(item([said("sim")]))).not.toBeNull();
    expect(answers).toEqual([]);
  });

  it("that the server does not take is told, on the web, and the next has its turn", async () => {
    await raise(approval("a"), approval("b"));
    result = { ok: false, status: 403 };
    expect(await asks.take(item([said("sim")]))).toBeNull();
    await flush();
    expect(texts()[1]).toContain("https://dmz.example.test");
    expect(texts()[2]).toContain("run b");
  });
});

describe("\"stop\" while a question waits", () => {
  const question = (id: string, options: string[]) => line(id, { kind: "options", card: { title: "Question", subtitle: `which ${id}`, options, requestType: "question", requestId: `r-${id}` } as OptionCardData });

  it("is an answer when it is one of its options, to who was asked", async () => {
    await raise(question("a", ["Continuar", "Parar"]));
    expect([asks.offers("talk", "ana", "parar"), asks.offers("talk", "rui", "parar"), asks.offers("elsewhere", "ana", "parar")]).toEqual([true, false, false]);
    expect(await asks.take(item([said("parar")]))).toBeNull();
    expect(answers).toHaveLength(1);
  });

  it("is none to a question that takes any words: it goes on, to stop the work", async () => {
    await raise(question("a", []));
    expect(asks.offers("talk", "ana", "parar")).toBe(false);
    expect(await asks.take(item([said("parar")]))).not.toBeNull();
    expect(answers).toEqual([]);
    expect(await asks.take(item([said("the press")]))).toBeNull();
  });

  it("is none to an approval", async () => {
    await raise(approval("a"));
    expect(asks.offers("talk", "ana", "parar")).toBe(false);
  });
});

it("tells whether the bot waits for a person now, and not by a question they wrote past", () => {
  const line = (more: object) => ({ id: "x", at: 0, kind: "text", role: "bot", ...more }) as Message, asked = line({ card: { requestId: "r", kind: "question", tool: "AskUserQuestion", ask: { questions: [{ question: "Q?", options: [{ label: "A" }] }] } } });
  const person = line({ role: "user" });
  expect(waitsNow([person, asked])).toBe(true);
  expect(waitsNow([person, line({ card: { requestId: "r" } })])).toBe(true);
  expect(waitsNow([person, asked, person, line({ text: "working" })])).toBe(false);
  expect([waitsNow([]), waitsNow([person]), waitsNow([person, line({ card: { requestId: "r", answered: "allow" } })])]).toEqual([false, false, false]);
});
