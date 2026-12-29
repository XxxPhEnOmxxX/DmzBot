import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MediaTooLargeError, mediaSink, type MediaKind, type OutMedia, type Outgoing } from "../driver.ts";
import { createFakeTelegram, type FakeAnswer, type FakeTelegram } from "../testing/fake-telegram.ts";
import { createTelegramApi } from "./telegram-api.ts";
import { createSending } from "./telegram-send.ts";

const TOKEN = ["900", "Ab_9-".repeat(7)].join(":"), MB = 1024 * 1024;
let fake: FakeTelegram, stop: AbortController, refused: number, moves: number[][], sending: ReturnType<typeof createSending>;
const make = (times: object = {}) => createSending({
  api: createTelegramApi({ token: () => TOKEN, fetch: fake.fetch, signal: stop.signal }), bot: { id: 900, username: "caixa_bot" }, stop: stop.signal,
  unknownToken: () => { refused += 1; }, moved: async (chat, to) => { moves.push([chat, to]); }, times: { conversationMs: 0, channelMs: 0, laterMs: 5_000, ...times },
});
beforeEach(() => { fake = createFakeTelegram({ token: TOKEN }); stop = new AbortController(); refused = 0; moves = []; sending = make(); });
afterEach(() => { stop.abort(); fake.check(); });

const out = (more: Partial<Outgoing> = {}): Outgoing => ({ conversation: "900:7", id: "m1", reply: true, text: "oi", ...more });
const file = (kind: MediaKind, more: Partial<OutMedia> = {}): OutMedia => ({ kind, name: "arquivo.bin", mime: "application/octet-stream", bytes: 3, async *read() { yield Buffer.from("abc"); }, ...more });
const methods = () => fake.calls.map(({ method }) => method);
const SENDS = ["sendMessage", "sendPhoto", "sendVoice", "sendAudio", "sendDocument"] as const;
/** What each send answers, one after the other; the usual once they are over. */
const plan = (...answers: FakeAnswer[]) => { for (const method of SENDS) fake.on(method, () => answers.shift() ?? { result: { message_id: 77 } }); };

describe("a text", () => {
  it("goes as plain text with its entities, no preview, and an answer to what it answers", async () => {
    plan();
    expect(await sending.send(out({ text: "**Olá** <b>x</b>", replyTo: "5" }))).toEqual({ is: "sent", id: "77" });
    expect(fake.calls[0]!.params).toEqual({
      chat_id: 7, text: "Olá <b>x</b>", entities: [{ type: "bold", offset: 0, length: 3 }], link_preview_options: { is_disabled: true },
      reply_parameters: { message_id: 5, allow_sending_without_reply: true },
    });
    await sending.send(out({ conversation: "900:-100123", replyTo: "x" }));
    expect(fake.calls[1]!.params).toEqual({ chat_id: -100123, text: "oi", link_preview_options: { is_disabled: true } });
  });

  it("goes once more without its entities when Telegram does not take them, and not a third time", async () => {
    const badly = { code: 400, description: "Bad Request: can't parse entities" };
    plan(badly);
    expect(await sending.send(out({ text: "**Olá**" }))).toMatchObject({ is: "sent" });
    expect(fake.calls.map(({ params }) => "entities" in params)).toEqual([true, false]);
    plan(badly, badly);
    expect(await sending.send(out({ text: "**Olá**" }))).toEqual({ is: "refused", why: "unsupported" });
    expect(fake.calls).toHaveLength(4);
  });
});

describe("what Telegram answers", () => {
  it("becomes what the core knows", async () => {
    for (const [answer, expected] of [
      [{ code: 429, description: "Too Many Requests", parameters: { retry_after: 7 } }, { is: "later", afterMs: 7_000 }], [{ code: 429, description: "Too Many Requests" }, { is: "later", afterMs: 5_000 }],
      [{ code: 403, description: "Forbidden: bot was blocked by the user" }, { is: "refused", why: "blocked-by-them" }], [{ code: 400, description: "Bad Request: chat not found" }, { is: "refused", why: "gone" }],
      [{ code: 413, description: "Request Entity Too Large" }, { is: "refused", why: "too-large" }], [{ code: 400, description: "Bad Request: something new" }, { is: "refused", why: "unsupported" }],
      [{ code: 500, description: "Internal" }, { is: "unknown" }], [{ code: 502, description: "Bad Gateway" }, { is: "unknown" }], [{ result: {} }, { is: "unknown" }],
    ] as const) {
      plan(answer);
      const before = fake.calls.length;
      expect(await sending.send(out()), JSON.stringify(answer)).toEqual(expected);
      expect(fake.calls).toHaveLength(before + 1);
    }
    expect(refused).toBe(0);
  });

  it("tells what never left from what may have arrived", async () => {
    for (const [failure, is] of [["no-name", "later"], ["refused", "later"], ["cut", "unknown"], ["not-json", "unknown"]] as const) {
      fake.fail(failure);
      expect((await sending.send(out())).is, failure).toBe(is);
    }
  });

  it("puts the message off and the channel out when the token is no longer good", async () => {
    plan({ code: 401, description: "Unauthorized" });
    expect(await sending.send(out())).toMatchObject({ is: "later" });
    expect(refused).toBe(1);
  });
});

describe("in a group", () => {
  const there = (more: Partial<Outgoing> = {}) => out({ conversation: "900:-55", ...more });

  it("that goes on under another id, says so and puts the message off, for the core to say where it goes", async () => {
    plan({ code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: -100123 } });
    for (const message of [there(), there({ media: file("image") })]) {
      const before = fake.calls.length;
      plan({ code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: -100123 } });
      expect(await sending.send(message)).toMatchObject({ is: "later" });
      expect(fake.calls).toHaveLength(before + 1);
    }
    expect(moves).toEqual([[-55, -100123], [-55, -100123]]);
  });

  it("holds back what passes twenty in a minute, there alone, and takes no place with what it held", async () => {
    sending = make({ groupMs: 250 });
    for (let one = 0; one < 20; one += 1) expect(await sending.send(there())).toMatchObject({ is: "sent" });
    const held = await sending.send(there());
    expect(held).toEqual({ is: "later", afterMs: expect.any(Number), paced: true });
    const { afterMs } = held as { afterMs: number };
    expect(afterMs).toBeGreaterThan(0);
    expect(afterMs).toBeLessThanOrEqual(250);
    expect(await sending.send(there())).toMatchObject({ is: "later" });
    expect(fake.calls).toHaveLength(20);
    expect(await sending.send(there({ conversation: "900:-56" })), "another group").toMatchObject({ is: "sent" });
    for (let one = 0; one < 21; one += 1) expect(await sending.send(out()), "someone directly").toMatchObject({ is: "sent" });
    await new Promise((done) => setTimeout(done, afterMs + 20));
    expect(await sending.send(there())).toMatchObject({ is: "sent" });
  });

  it("is left when told to, and says whether the bot may still be there", async () => {
    for (const [answer, gone] of [[{ result: true }, true], [{ code: 403, description: "Forbidden: bot is not a member of the supergroup chat" }, true], [{ code: 400, description: "Bad Request: chat not found" }, true],
      [{ code: 400, description: "Bad Request: something new" }, false], [{ code: 429, description: "Too Many Requests" }, false], [{ code: 502, description: "Bad Gateway" }, false]] as const) {
      fake.on("leaveChat", () => answer);
      expect(await sending.leave("900:-55"), JSON.stringify(answer)).toBe(gone);
    }
    expect(fake.calls.map(({ params }) => params)).toEqual(Array.from({ length: 6 }, () => ({ chat_id: -55 })));
    fake.on("leaveChat", () => ({ result: true }));
    for (const other of ["900:7", "901:-55", "x"]) expect(await sending.leave(other), other).toBe(false);
    expect(fake.calls).toHaveLength(6);
    fake.fail("cut");
    expect(await sending.leave("900:-55")).toBe(false);
    fake.on("leaveChat", () => ({ code: 401, description: "Unauthorized" }));
    expect([await sending.leave("900:-55"), refused]).toEqual([false, 1]);
    stop.abort();
    const before = fake.calls.length;
    expect([await sending.leave("900:-55"), fake.calls.length]).toEqual([false, before]);
  });
});

describe("what does not leave", () => {
  it("is what has no place, is past a limit, or has nothing in it", async () => {
    for (const conversation of ["901:7", "7", "900:x", "900:", "", "900:7:1"]) expect(await sending.send(out({ conversation })), conversation).toEqual({ is: "refused", why: "gone" });
    expect(await sending.send(out({ media: file("image"), text: "x".repeat(1025) }))).toEqual({ is: "refused", why: "too-large" });
    expect(await sending.send(out({ media: file("image", { bytes: 10 * MB + 1 }) }))).toEqual({ is: "refused", why: "too-large" });
    expect(await sending.send(out({ text: "x".repeat(4097) }))).toEqual({ is: "refused", why: "too-large" });
    for (const text of ["", " \n", undefined]) expect(await sending.send(out({ text }))).toEqual({ is: "refused", why: "unsupported" });
    expect(fake.calls).toEqual([]);
  });

  it("does not count in a caption the marks that become formatting", async () => {
    expect(await sending.send(out({ media: file("image"), text: `**${"x".repeat(1024)}**` }))).toMatchObject({ is: "sent" });
  });
});

describe("a file", () => {
  it("goes by the method of its kind, with its caption", async () => {
    for (const [kind, mime, method, field] of [["image", "image/png", "sendPhoto", "photo"], ["voice", "audio/ogg", "sendVoice", "voice"], ["audio", "audio/mpeg", "sendAudio", "audio"], ["audio", "audio/x-m4a", "sendAudio", "audio"], ["audio", "audio/wav", "sendDocument", "document"], ["document", "application/pdf", "sendDocument", "document"]] as const) {
      const before = fake.calls.length;
      expect(await sending.send(out({ text: "**veja**", media: file(kind, { mime }) })), kind).toMatchObject({ is: "sent" });
      const [call] = fake.calls.slice(before);
      expect(call).toMatchObject({ method, params: { chat_id: "7", caption: "veja", caption_entities: '[{"type":"bold","offset":0,"length":4}]' }, file: { field, mime, name: "arquivo.bin" } });
      expect(call!.params).not.toHaveProperty("text");
    }
    await sending.send(out({ text: undefined, media: file("document") }));
    expect(fake.calls.at(-1)!.params).toEqual({ chat_id: "7" });
  });

  it("goes once as a document when Telegram does not take it as it is", async () => {
    const no = { code: 400, description: "Bad Request: PHOTO_INVALID_DIMENSIONS" };
    for (const kind of ["image", "voice"] as const) {
      const before = fake.calls.length;
      plan(no);
      expect(await sending.send(out({ media: file(kind) })), kind).toMatchObject({ is: "sent" });
      expect(methods().slice(before)).toEqual([kind === "image" ? "sendPhoto" : "sendVoice", "sendDocument"]);
      expect(fake.calls.at(-1)!.file!.bytes.toString()).toBe("abc");
    }
    const before = fake.calls.length;
    plan(no, no);
    expect(await sending.send(out({ media: file("audio", { mime: "audio/mpeg" }) }))).toEqual({ is: "refused", why: "unsupported" });
    plan(no);
    expect(await sending.send(out({ media: file("document") }))).toEqual({ is: "refused", why: "unsupported" });
    expect(methods().slice(before)).toEqual(["sendAudio", "sendDocument", "sendDocument"]);
    plan({ code: 400, description: "Bad Request: file is too big" });
    expect(await sending.send(out({ media: file("image") }))).toEqual({ is: "refused", why: "too-large" });
  });
});

describe("a question", () => {
  it("has a button in a line of its own for each choice, which carries only its place", async () => {
    const long = "x".repeat(200);
    await sending.send(out({ choices: ["Sim", long] }));
    expect(fake.calls[0]!.params).toMatchObject({ text: "oi", reply_markup: { inline_keyboard: [[{ text: "Sim", callback_data: "0" }], [{ text: long, callback_data: "1" }]] } });
    await sending.send(out({ choices: [] }));
    expect(fake.calls[1]!.params).not.toHaveProperty("reply_markup");
    await sending.send(out({ choices: ["Sim"], media: file("image") }));
    expect(fake.calls[2]!.params).toMatchObject({ reply_markup: '{"inline_keyboard":[[{"text":"Sim","callback_data":"0"}]]}' });
    expect(await sending.send(out({ choices: Array(11).fill("x") }))).toEqual({ is: "refused", why: "unsupported" });
  });
});

describe("the pace", () => {
  it("spaces what goes to one conversation, in order and with no wait asked of the core, and holds up no other", async () => {
    sending = make({ conversationMs: 60 });
    const at: [string, number][] = [], from = performance.now();
    fake.on("sendMessage", ({ params }) => { at.push([String(params.text), performance.now() - from]); return { result: { message_id: 1 } }; });
    const five = ["a", "b", "c", "d", "e"].map((text) => sending.send(out({ text })));
    await sending.send(out({ conversation: "900:8", text: "other" }));
    expect(at.map(([text]) => text)).toEqual(["a", "other"]);
    expect((await Promise.all(five)).map(({ is }) => is)).toEqual(Array(5).fill("sent"));
    const mine = at.filter(([text]) => text !== "other");
    expect(mine.map(([text]) => text)).toEqual(["a", "b", "c", "d", "e"]);
    for (let one = 1; one < 5; one += 1) expect(mine[one]![1]).toBeGreaterThanOrEqual(60 * one - 5);
  });

  it("spaces what goes to all of them", async () => {
    sending = make({ channelMs: 30 });
    const from = performance.now();
    await Promise.all(Array.from({ length: 5 }, (_, at) => sending.send(out({ conversation: `900:${at + 1}` }))));
    expect(performance.now() - from).toBeGreaterThanOrEqual(115);
  });
});

describe("stopping", () => {
  it("leaves in doubt what was on its way, and puts off what waited its turn and what comes after", async () => {
    sending = make({ conversationMs: 60_000 });
    let asked = false;
    fake.on("sendMessage", () => { asked = true; return new Promise(() => {}); });
    const leaving = sending.send(out()), waiting = sending.send(out({ id: "m2" }));
    while (!asked) await new Promise((done) => setTimeout(done, 1));
    stop.abort();
    expect(await leaving).toEqual({ is: "unknown" });
    expect(await waiting).toMatchObject({ is: "later" });
    expect(await sending.send(out({ id: "m3" }))).toMatchObject({ is: "later" });
    expect(fake.calls).toHaveLength(1);
    await sending.settled();
  });
});

describe("a signal", () => {
  it("shows that it is typing, and lets the rest go", async () => {
    await sending.show("900:7", "typing");
    expect(fake.calls).toEqual([{ method: "sendChatAction", params: { chat_id: 7, action: "typing" } }]);
    fake.on("sendChatAction", () => ({ code: 400, description: "Bad Request" }));
    await sending.show("900:7", "typing");
    fake.fail("cut");
    await sending.show("900:7", "typing");
    await sending.show("900:7", "read");
    await sending.show("901:7", "typing");
    expect(methods(), "the one that was cut is not counted").toEqual(["sendChatAction", "sendChatAction"]);
  });

  it("takes no place of an answer in a group, and is not shown where the group takes no more", async () => {
    const there = () => out({ conversation: "900:-55" });
    for (let one = 0; one < 25; one += 1) await sending.show("900:-55", "typing");
    for (let one = 0; one < 20; one += 1) expect(await sending.send(there())).toMatchObject({ is: "sent" });
    const had = fake.calls.length;
    await sending.show("900:-55", "typing");
    expect(fake.calls).toHaveLength(had);
    await sending.show("900:-56", "typing");
    expect(fake.calls, "another group").toHaveLength(had + 1);
  });

  it("is let go for as long as Telegram asks, everywhere, while the answers go", async () => {
    fake.on("sendChatAction", () => ({ code: 429, description: "Too Many Requests", parameters: { retry_after: 0.2 } }));
    await sending.show("900:7", "typing");
    fake.on("sendChatAction", () => ({ result: true }));
    await sending.show("900:7", "typing");
    await sending.show("900:8", "typing");
    expect(methods()).toEqual(["sendChatAction"]);
    expect(await sending.send(out())).toMatchObject({ is: "sent" });
    await new Promise((done) => setTimeout(done, 220));
    await sending.show("900:7", "typing");
    expect(methods()).toEqual(["sendChatAction", "sendMessage", "sendChatAction"]);
  });
});

describe("a file from Telegram", () => {
  const taking = () => { const got: Uint8Array[] = []; return { got, sink: mediaSink(20 * MB, async (part) => { got.push(part); }) }; };

  it("is found by its reference and handed over", async () => {
    fake.keep("voice/one.oga", Buffer.from("hello"));
    const { got, sink } = taking();
    await sending.media("voice/one.oga", sink);
    expect(Buffer.concat(got).toString()).toBe("hello");
  });

  it("is too large past what a bot may take, whether Telegram says so before or in its answer", async () => {
    fake.keep("big", Buffer.alloc(21 * MB));
    await expect(sending.media("big", taking().sink)).rejects.toEqual(new MediaTooLargeError(20 * MB));
    fake.on("getFile", () => ({ result: { file_path: "big", file_size: 21 * MB } }));
    await expect(sending.media("big", taking().sink)).rejects.toEqual(new MediaTooLargeError(20 * MB));
    expect(fake.handedOver("big")).toBe(0);
  });

  it("that Telegram will never give is told from one to ask for again", async () => {
    await expect(sending.media("none", taking().sink)).rejects.toMatchObject({ code: 400, status: 400 });
    for (const code of [401, 429, 500]) {
      fake.on("getFile", () => ({ code, description: "no" }));
      await expect(sending.media("none", taking().sink)).rejects.not.toHaveProperty("status");
    }
    fake.usual("getFile");
    fake.fail("cut");
    await expect(sending.media("none", taking().sink)).rejects.not.toHaveProperty("status");
  });

  it("says by method and code why it could not be had", async () => {
    await expect(sending.media("none", taking().sink)).rejects.toMatchObject({ name: "TelegramCallError", method: "getFile", code: 400 });
    for (const result of [null, {}, { file_path: 3 }]) {
      fake.on("getFile", () => ({ result }));
      await expect(sending.media("none", taking().sink)).rejects.toMatchObject({ name: "TelegramCallError", method: "getFile" });
    }
  });
});
