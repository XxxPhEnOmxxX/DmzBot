import { beforeEach, describe, expect, it } from "vitest";

import { BOT_PAUSED_CODE } from "../../shared/bot-limit.ts";
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import { messengerSendId } from "../messenger-lines.ts";
import type { Received, ReceivedMessage } from "../messengers/intake.ts";
import { personKeyOf } from "../person-key.ts";
import type { Message } from "../store.ts";
import { createMessengerPerson } from "./messenger-person.ts";

const KEY = "a".repeat(43), LATER = "b".repeat(43), ANA = personKeyOf("ana");
const message = (text: string | undefined, more: Partial<ReceivedMessage> = {}): ReceivedMessage => ({ key: KEY, at: 1, ...(text === undefined ? {} : { text }), forwarded: false, missed: false, ...more });
const item = (messages: ReceivedMessage[], more: Partial<Received> = {}): Received => ({ channel: "c", conversation: "talk", who: { person: "ana" }, bot: "bot", link: "l", by: "owner", messages, changes: [], ...more });

let sends: DirectSendInput[], thread: Message[], events: string[], answer: () => DirectSendReceipt, queued: string[], person: ReturnType<typeof createMessengerPerson>;
const make = () => createMessengerPerson({
  store: { messagesFor: () => thread, appendMessage: (_thread, line) => { const made = { id: `m${thread.length}`, at: 0, ...line } as Message; thread.push(made); return made; } },
  person: (key) => (key === ANA ? { name: "Ana", email: "ana@acme.test" } : null),
  conversation: (key, bot) => (key === ANA && bot === "bot" ? "main" : null),
  send: async (input) => { sends.push(input); events.push("send"); return answer(); },
  queued: (_bot, _thread, sendId) => queued.includes(sendId),
  answeredLine: (_conversation, key) => (key === LATER ? "reply-1" : null),
  readOutside: (threadId) => { events.push(`outside ${threadId}`); },
  waits: (conversation, bot) => { events.push(`waits ${conversation} ${bot}`); },
  failed: (conversation, bot) => { events.push(`failed ${conversation} ${bot}`); },
  language: () => undefined,
});
const refusal = (status: number, more: object = {}) => () => { throw Object.assign(new Error("no"), { status, ...more }); };

beforeEach(() => {
  sends = []; thread = []; events = []; queued = [];
  answer = () => ({ ok: true, threadId: "main", message: { id: "x" } as Message });
  person = make();
});

describe("a linked person's message", () => {
  it("goes into their main conversation with the bot, as theirs, with an id of the message's own", async () => {
    await person.deliver(item([message("Bom dia")]));
    expect(sends).toEqual([{
      botId: "bot", threadId: "main", text: "Bom dia", sendId: messengerSendId(KEY), sender: { name: "Ana", id: ANA },
      trigger: { kind: "user", email: "ana@acme.test", label: "Ana" }, personPresent: true,
    }]);
    expect(events, "their own words are no outside reading").toEqual(["send"]);
  });

  it("opens no second turn when it is delivered again, begun or still in the queue", async () => {
    thread = [{ id: "had", at: 0, role: "user", kind: "text", text: "Bom dia", sendId: messengerSendId(KEY) }];
    await person.deliver(item([message("Bom dia")]));
    thread = [];
    queued = [messengerSendId(KEY)];
    await person.deliver(item([message("Bom dia")]));
    expect(sends).toEqual([]);
  });

  it("is one turn for all that came together, and a tapped choice is what it says", async () => {
    await person.deliver(item([message("one"), message("two", { key: LATER }), message(undefined, { key: "c".repeat(43), choice: "Yes" })]));
    expect(sends.map(({ text }) => text)).toEqual(["one\n\ntwo\n\nYes"]);
  });

  it("forwarded is quoted apart from their words, and marks the conversation before the bot reads it", async () => {
    await person.deliver(item([message("What is this?"), message("Pay now\nor else", { key: LATER, forwarded: true })]));
    expect(events).toEqual(["outside main", "send"]);
    expect(sends[0]!.text).toMatch(/^What is this\?\n\n.*forwarded.*\n> Pay now\n> or else$/i);
  });

  it("says a file came that cannot be opened yet, and nothing at all when there is nothing", async () => {
    await person.deliver(item([message(undefined, { media: [{ ref: "r", kind: "image", name: "a]\nb.png" }] })]));
    expect(sends[0]!.text).toContain("a] b.png");
    await person.deliver(item([message("  ", { key: LATER })]));
    expect(sends).toHaveLength(1);
  });

  it("answers the message it answers, the bot's or their own", async () => {
    thread = [{ id: "reply-1", at: 0, role: "bot", kind: "text", text: "Which?" }, { id: "own", at: 0, role: "user", kind: "text", text: "x", sendId: messengerSendId("d".repeat(43)) }];
    await person.deliver(item([message("the first", { replyTo: LATER })]));
    await person.deliver(item([message("again", { key: "e".repeat(43), replyTo: "d".repeat(43) })]));
    await person.deliver(item([message("lost", { key: "f".repeat(43), replyTo: "z".repeat(43) })]));
    expect(sends.map(({ replyTo }) => replyTo?.id)).toEqual(["reply-1", "own", undefined]);
  });

  it("changed or taken back later is noted, and nothing is done again", async () => {
    await person.deliver(item([], { changes: [{ of: KEY, text: "Boa noite" }, { of: LATER, text: null }] }));
    expect(sends).toEqual([]);
    expect(thread).toHaveLength(2);
    expect(thread.every((line) => line.role === "bot" && line.kind === "activity" && line.tool?.name.startsWith("notice: "))).toBe(true);
    expect(thread[0]!.tool!.name).toContain("Boa noite");
  });
});

describe("a message that cannot begin yet", () => {
  it("waits for a paused bot and says so once, and for a restart in silence", async () => {
    answer = refusal(409, { code: BOT_PAUSED_CODE });
    for (let i = 0; i < 5; i++) await expect(person.deliver(item([message("hi")]))).rejects.toThrow();
    expect(events.filter((one) => one !== "send")).toEqual(["waits talk bot"]);
    answer = refusal(409, { body: { code: "restarting" } });
    for (let i = 0; i < 5; i++) await expect(person.deliver(item([message("hi", { key: LATER })]))).rejects.toThrow();
    expect(events.filter((one) => one !== "send")).toEqual(["waits talk bot"]);
  });

  it("says it failed once and is let go: at once over the spending limit, after three tries otherwise", async () => {
    answer = refusal(409, { body: { code: "spend_cap" } });
    await person.deliver(item([message("hi")]));
    expect(events).toEqual(["send", "failed talk bot"]);
    events = [];
    answer = refusal(404);
    for (let i = 0; i < 2; i++) await expect(person.deliver(item([message("hi", { key: LATER })]))).rejects.toThrow();
    await person.deliver(item([message("hi", { key: LATER })]));
    expect(events).toEqual(["send", "send", "send", "failed talk bot"]);
  });

  it("taken out of the queue on the web is over, with nothing to say", async () => {
    answer = refusal(409, { errorKey: "serverError.send.cancelled" });
    await person.deliver(item([message("hi")]));
    expect(events).toEqual(["send"]);
  });

  it("is told that its work waits for a place, once, and only its own", async () => {
    answer = () => { person.workWaits("other"); person.workWaits("main"); return { ok: true, queued: true, queueId: "q", threadId: "main", reason: "capacity" }; };
    await person.deliver(item([message("hi")]));
    person.workWaits("main");
    expect(events).toEqual(["send", "waits talk bot"]);
  });

  it("of someone no longer here comes again, to be judged again", async () => {
    await expect(person.deliver(item([message("hi")], { who: { person: "gone" } }))).rejects.toThrow();
    await expect(person.deliver(item([message("hi")], { who: { contact: "c1" } }))).rejects.toThrow();
    expect(sends).toEqual([]);
  });
});
