import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../server-line-packs.ts";
import { permissionGaps, undeclared } from "../abilities.ts";
import type { ConnectionState, DriverContext, Incoming, MessengerConnection, MessengerDriver } from "../driver.ts";
import { memorySession, messengerContract, type ContractRig } from "../testing/contract.ts";
import { createFakeTelegram, type FakeAnswer, type FakeTelegram } from "../testing/fake-telegram.ts";
import { createTelegram } from "./telegram.ts";

const tokenOf = (bot: number) => [String(bot), "Ab_9-".repeat(7)].join(":");
const TOKEN = tokenOf(123456789);
const CHANGES_THE_BOT = /^(?:set|delete|log|close|promote|ban|create|edit(?!MessageReplyMarkup))/i;

/** How much later than now the connection believes it is. */
let ahead = 0;
let fake: FakeTelegram, driver: MessengerDriver, warned: string[];
const open: MessengerConnection[] = [];
beforeEach(() => {
  fake = createFakeTelegram({ token: TOKEN });
  driver = createTelegram({ fetch: fake.fetch, now: () => Date.now() + ahead, times: { storeMs: 5, busyRetryMs: 5 } });
  ahead = 0;
  warned = [];
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { warned.push(args.map(String).join(" ")); });
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((one) => one.close()));
  fake.check();
  for (const { method } of fake.calls) expect(method).not.toMatch(CHANGES_THE_BOT);
  expect(warned.join("\n")).not.toContain(TOKEN.split(":")[1]);
  vi.restoreAllMocks();
});

/** A channel with its own storage, which outlives each connection. */
function channel(id = "ch_1", { token = TOKEN as string | null, receive }: { token?: string | null; receive?: DriverContext["receive"] } = {}) {
  const kept = { point: null as string | null, addresses: [] as string[], states: [] as ConnectionState[], got: [] as Incoming[] };
  const ref = () => ({ id, kind: "telegram", settings: {}, ...(kept.addresses.length ? { address: kept.addresses.at(-1)! } : {}) });
  const session = memorySession();
  const connect = async (stop = new AbortController(), by = driver) => {
    const connection = await by.open({
      channel: ref(), signal: stop.signal, account: () => ({ read: () => null, write: () => {} }), address: (value) => { kept.addresses.push(value); }, accountName: () => {}, state: (next) => { kept.states.push(next); }, pairing: () => {}, notDelivered: () => {}, mayResend: () => true,
      secrets: { read: (name) => (name === "token" && token !== null ? Buffer.from(token) : null), write: () => {}, clear: () => {} },
      session, cursor: { read: () => kept.point, write: (value) => { kept.point = value; } },
      receive: receive ?? (async (message) => { kept.got.push(message); }),
    });
    open.push(connection);
    return connection;
  };
  return { ...kept, kept, ref, session, connect };
}
const called = () => fake.calls.map(({ method }) => method);

describe("what it is", () => {
  it("declares what Telegram gives a bot", () => {
    expect(undeclared(driver.can)).toBeNull();
    expect(driver).toMatchObject({ kind: "telegram", setup: [{ name: "token", secret: true }] });
    expect(driver.can).toMatchObject({ starts: "never", replyWindowMs: null, groups: "existing", groupReads: "by-role", choices: 10, text: { max: 4096, style: "markdown" }, signals: { read: false, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: false, opensBy: "start-link" });
    expect(driver.identitySpace(channel("a").ref())).toBe(driver.identitySpace(channel("b").ref()));
  });

  it("takes part in groups that exist, so that permission can be given, unless whoever makes it says not", () => {
    expect(permissionGaps(driver.can)).toEqual({});
    expect(permissionGaps(createTelegram({ fetch: fake.fetch, groups: false }).can)).toEqual({ groups: "no-groups", "manage-group": "no-groups" });
  });

  it("has a start link once it knows the bot's name, and only for what a link can carry", async () => {
    const one = channel();
    expect(driver.link(one.ref(), "abc")).toBeNull();
    await one.connect();
    expect(driver.link(one.ref(), "Ab_9-")).toBe("https://t.me/caixa_bot?start=Ab_9-");
    expect(driver.link(one.ref(), "x".repeat(64))).not.toBeNull();
    for (const code of ["", "x".repeat(65), "a b", "a&b=c", "é", "a\n"]) expect(driver.link(one.ref(), code), JSON.stringify(code)).toBeNull();
    expect(driver.link({ ...one.ref(), address: "evil.test/x?" }, "abc")).toBeNull();
  });
});

describe("opening", () => {
  it("checks the token, looks for a webhook, tells the bot's name and is on", async () => {
    const one = channel();
    await one.connect();
    expect(called().slice(0, 2)).toEqual(["getMe", "getWebhookInfo"]);
    expect(one.states).toEqual([{ is: "connecting" }, { is: "on" }]);
    expect(one.addresses).toEqual(["caixa_bot"]);
  });

  it("tells the name again at each opening, as it is then", async () => {
    const one = channel();
    await (await one.connect()).close();
    fake.on("getMe", () => ({ result: { id: 123456789, is_bot: true, username: "outro_bot" } }));
    await one.connect();
    expect(one.addresses).toEqual(["caixa_bot", "outro_bot"]);
  });

  it("is refused for its credentials when Telegram does not know the token, or it is none", async () => {
    for (const [token, code] of [[TOKEN, 401], [TOKEN, 404], ["not a token", 0], [null, 0]] as const) {
      if (code) fake.on("getMe", () => ({ code, description: "Unauthorized" }));
      const one = channel("ch_1", { token });
      await expect(one.connect(), String(code)).rejects.toThrow();
      expect(one.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
    }
  });

  it("takes a token pasted with the space or the line around it", async () => {
    const one = channel("ch_1", { token: ` ${TOKEN}\n` });
    await one.connect();
    expect(one.states.at(-1)).toEqual({ is: "on" });
  });

  it("does not open, and refuses nothing, when Telegram cannot be reached or says something else", async () => {
    for (const failure of ["no-name", "refused", "cut", "not-json", "redirect"] as const) {
      const one = channel();
      fake.fail(failure);
      await expect(one.connect(), failure).rejects.toThrow();
      expect(one.states).toEqual([{ is: "connecting" }]);
    }
    for (const result of [null, {}, { id: "1", username: "x" }, { id: 1.5, username: "caixa_bot" }, { id: 1 }, { id: 1, username: "a/b" }]) {
      fake.on("getMe", () => ({ result }));
      const one = channel();
      await expect(one.connect(), JSON.stringify(result)).rejects.toThrow();
      expect(one.states).toEqual([{ is: "connecting" }]);
    }
  });

  it("is in use when another system has a webhook on it, which stays there and is told to nobody", async () => {
    fake.on("getWebhookInfo", () => ({ result: { url: "https://other.test/hook-secret" } }));
    const one = channel(), error = await one.connect().then(() => null, (thrown: Error) => thrown);
    expect(one.states.at(-1)).toEqual({ is: "refused", why: "in-use" });
    expect(called()).toEqual(["getMe", "getWebhookInfo"]);
    expect([warned.join("\n"), String(error?.stack), JSON.stringify(one.states)].join("\n")).not.toContain("other.test");
  });

  it("gives a bot to one channel at a time", async () => {
    const one = channel("ch_1"), two = channel("ch_2"), first = await one.connect();
    await expect(two.connect()).rejects.toThrow();
    expect(two.states.at(-1)).toEqual({ is: "refused", why: "in-use" });
    expect(two.addresses).toEqual([]);
    expect(one.states.at(-1)).toEqual({ is: "on" });
    await first.close();
    await two.connect();
    expect(two.states.at(-1)).toEqual({ is: "on" });
  });

  it("stopped halfway it does not open, and leaves the bot to another channel", async () => {
    for (const method of ["getMe", "getWebhookInfo"] as const) {
      const stop = new AbortController(), one = channel("ch_1");
      fake.on(method, () => { stop.abort(); return { result: method === "getMe" ? { id: 123456789, username: "caixa_bot" } : { url: "" } }; });
      await expect(one.connect(stop), method).rejects.toThrow();
      expect(one.states, method).toEqual([{ is: "connecting" }]);
      fake.on(method, () => ({ result: method === "getMe" ? { id: 123456789, username: "caixa_bot" } : { url: "" } }));
      await (await channel("ch_2").connect()).close();
    }
    const later = new AbortController();
    await channel("ch_1").connect(later);
    later.abort();
    await (await channel("ch_2").connect()).close();
    const stopped = new AbortController();
    stopped.abort();
    const before = fake.calls.length;
    await expect(channel().connect(stopped)).rejects.toThrow();
    expect(fake.calls).toHaveLength(before);
  });
});

const lia = { id: 7, is_bot: false, first_name: "Lia" };
let sent = 0;
const says = (text: string, more: object = {}) => fake.tell({ message: { message_id: ++sent, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: lia, text, ...more } });
const texts = (got: Incoming[]) => got.map((one) => (one.is === "message" ? one.text : one.is));
const reads = () => fake.calls.filter(({ method }) => method === "getUpdates").map(({ params }) => params);
const DAY = 24 * 60 * 60_000;

describe("reading", () => {
  it("asks for the same kinds each time, and waits for what comes", async () => {
    const one = channel();
    await one.connect();
    says("one");
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["one"]));
    await vi.waitFor(() => expect(reads().length).toBeGreaterThan(3));
    for (const asked of reads()) expect(asked).toMatchObject({ timeout: 50, allowed_updates: ["message", "edited_message", "callback_query", "my_chat_member", "chat_member"] });
  });

  it("confirms only what is stored, in the read right after, and no other read says a number", async () => {
    let stored = false;
    const one = channel("ch_1", { receive: async () => { await new Promise((done) => setTimeout(done, 40)); stored = true; } });
    const number = says("one");
    await one.connect();
    await vi.waitFor(() => expect(reads().length).toBeGreaterThan(3));
    expect(stored).toBe(true);
    expect(reads().filter(({ offset }) => offset !== undefined)).toEqual([expect.objectContaining({ offset: number + 1 })]);
    expect(reads()[1]).toMatchObject({ offset: number + 1 });
    expect(fake.waiting()).toBe(0);
  });

  it("says again the number that a failed read may not have taken", async () => {
    const one = channel(), number = says("one");
    let failing = true;
    await one.connect();
    await vi.waitFor(() => expect(one.got).toHaveLength(1));
    fake.on("getUpdates", () => (failing ? { code: 429, description: "Too Many Requests", parameters: { retry_after: 0.01 } } : { result: [] }));
    const from = reads().length;
    await vi.waitFor(() => expect(reads().length).toBeGreaterThan(from + 1));
    failing = false;
    expect(reads().some(({ offset }) => offset === number + 1)).toBe(true);
    expect(one.states.at(-1)).toEqual({ is: "on" });
  });

  it("brings what has a lower number than the last, after Telegram drew another start", async () => {
    const one = channel();
    fake.numberFrom(900_000);
    await one.connect();
    says("before");
    await vi.waitFor(() => expect(reads().some(({ offset }) => offset === 900_001)).toBe(true));
    await vi.waitFor(() => expect(reads().at(-1)).not.toHaveProperty("offset"));
    fake.numberFrom(12);
    says("after");
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["before", "after"]));
  });

  it("goes on from its point when opened again, but not from one kept for a week", async () => {
    const one = channel();
    fake.numberFrom(900_000);
    says("one");
    const first = await one.connect();
    await vi.waitFor(() => expect(one.kept.point).not.toBeNull());
    await first.close();
    expect(reads().at(-1)).not.toEqual({ offset: expect.anything() });
    let from = reads().length;
    const second = await one.connect();
    await vi.waitFor(() => expect(reads().length).toBeGreaterThan(from));
    expect(reads()[from]).toMatchObject({ offset: 900_001 });
    await second.close();
    ahead = 7 * DAY;
    fake.numberFrom(12);
    says("a week later");
    from = reads().length;
    await one.connect();
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["one", "a week later"]));
    expect(reads()[from]).not.toHaveProperty("offset");
  });

  it("does not take the point of another bot, nor one it cannot read", async () => {
    for (const point of ["5", "", "{}", `111:900:${Date.now()}`, "123456789:x:y", `123456789:900:${Date.now() + 2 * DAY}`]) {
      const one = channel();
      one.kept.point = point;
      const from = reads().length, connection = await one.connect();
      await vi.waitFor(() => expect(reads().length).toBeGreaterThan(from));
      expect(reads()[from], point).not.toHaveProperty("offset");
      await connection.close();
    }
  });

  it("brings everything of another bot put in the same channel, though its messages have the same numbers", async () => {
    const one = channel();
    says("of the first", { message_id: 1 });
    await (await one.connect(), vi.waitFor(() => expect(one.got).toHaveLength(1)));
    await open.splice(0)[0]!.close();
    const other = createFakeTelegram({ token: TOKEN });
    other.on("getMe", () => ({ result: { id: 555, username: "outra_caixa_bot" } }));
    other.tell({ message: { message_id: 1, date: 1_798_400_000, chat: { id: 7, type: "private" }, from: lia, text: "of the second" } });
    await one.connect(undefined, createTelegram({ fetch: other.fetch }));
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["of the first", "of the second"]));
    expect(new Set(one.got.map(({ conversation, id }) => `${conversation.id}/${id}`)).size).toBe(2);
  });
});

describe("what cannot be read or stored", () => {
  it("does not hold up what follows, and only its type is logged", async () => {
    const one = channel();
    fake.tell({ message: { message_id: 1, chat: { id: 7, type: "private" }, text: "a private word" } });
    says("", { text: undefined, sticker: { file_id: "s" } });
    fake.tell({ "a private field": "a private word" });
    says("next");
    await one.connect();
    await vi.waitFor(() => expect(texts(one.got)).toEqual([undefined, "next"]));
    expect(one.got[0]).toMatchObject({ unsupported: "sticker" });
    await vi.waitFor(() => expect(fake.waiting()).toBe(0));
    expect(one.states.at(-1)).toEqual({ is: "on" });
    expect(warned).toEqual([expect.stringMatching(/ch_1.*message$/), expect.stringMatching(/ch_1.*other$/)]);
    expect(warned.join()).not.toContain("private");
  });

  it("is offered again, the same and before the next, and at the fifth failure the channel falls with nothing lost", async () => {
    let failing = true;
    const offered: string[] = [], one = channel("ch_1", { receive: async (message) => { offered.push(message.id); if (failing) throw new Error("the disk is full"); one.got.push(message); } });
    says("one"); says("two");
    await one.connect();
    await vi.waitFor(() => expect(one.states.at(-1)).toEqual({ is: "down" }));
    expect(offered).toEqual(Array(5).fill(offered[0]));
    expect([one.kept.point, fake.waiting()]).toEqual([null, 2]);
    failing = false;
    await open.splice(0)[0]!.close();
    await one.connect();
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["one", "two"]));
    expect(one.got[0]!.id).toBe(offered[0]);
  });

  it("goes on when it is stored before the fifth", async () => {
    let failures = 4;
    const one = channel("ch_1", { receive: async (message) => { if (failures-- > 0) throw new Error("busy"); one.got.push(message); } });
    says("one"); says("two");
    await one.connect();
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["one", "two"]));
    expect(one.states.at(-1)).toEqual({ is: "on" });
  });
});

describe("falling", () => {
  it("bears another reader for a minute, and then says that the bot is in use", async () => {
    const one = channel();
    await one.connect();
    fake.on("getUpdates", () => ({ code: 409, description: "Conflict: terminated by other getUpdates request" }));
    const from = reads().length;
    await vi.waitFor(() => expect(reads().length).toBeGreaterThan(from + 3));
    ahead = 50_000;
    await new Promise((done) => setTimeout(done, 20));
    expect(one.states.at(-1)).toEqual({ is: "on" });
    fake.usual("getUpdates");
    says("meanwhile");
    await vi.waitFor(() => expect(texts(one.got)).toEqual(["meanwhile"]));
    fake.on("getUpdates", () => ({ code: 409, description: "Conflict" }));
    await new Promise((done) => setTimeout(done, 40));
    ahead += 50_000;
    await new Promise((done) => setTimeout(done, 20));
    expect(one.states.at(-1), "a new dispute has a minute of its own").toEqual({ is: "on" });
    ahead += 11_000;
    await vi.waitFor(() => expect(one.states.at(-1)).toEqual({ is: "refused", why: "in-use" }));
  });

  it("is refused when the token stops being good, and down over anything else", async () => {
    for (const [answer, state] of [[{ code: 401, description: "Unauthorized" }, { is: "refused", why: "credentials" }], [{ code: 500, description: "Internal" }, { is: "down" }], [{ result: "?" }, { is: "down" }], [{ result: [{}] }, { is: "down" }]] as const) {
      const one = channel(), connection = await one.connect();
      fake.on("getUpdates", () => answer);
      await vi.waitFor(() => expect(one.states.at(-1), JSON.stringify(answer)).toEqual(state));
      const from = reads().length;
      await new Promise((done) => setTimeout(done, 30));
      expect(reads()).toHaveLength(from);
      await connection.close();
      fake.usual("getUpdates");
    }
    for (const failure of ["no-name", "refused", "cut", "not-json"] as const) {
      const one = channel(), connection = await one.connect();
      fake.fail(failure);
      await vi.waitFor(() => expect(one.states.at(-1), failure).toEqual({ is: "down" }));
      await connection.close();
    }
  });
});

/** The common battery, against the fake: a person is a number, and a conversation the bot and that number. */
messengerContract("telegram", () => {
  const service = createFakeTelegram({ token: TOKEN, readsAll: true }), texts: string[] = [], number = (name: string) => Number.parseInt(name.replace(/^of-/, ""), 36);
  const where = `123456789:${number("c1")}`, from = (id: number | string) => ({ id: Number(id), is_bot: false, first_name: "Lia" });
  const chatOf = (conversation: string) => Number(conversation.split(":")[1]);
  let last = 0, files = 0, next: FakeAnswer | null = null, held: Promise<unknown> | null = null;
  const tell = (chat: string, sender: string, more: object) => { service.tell({ message: { message_id: ++last, date: Math.floor(Date.now() / 1000), chat: { id: Number(chat.split(":")[1]), type: "private" }, from: from(sender), ...more } }); return String(last); };
  service.on("sendMessage", async ({ params }) => {
    texts.push(String(params.text));
    await held;
    const answer = next ?? { result: { message_id: ++last } };
    next = null;
    return answer;
  });
  return {
    driver: createTelegram({ fetch: service.fetch, groups: true, times: { conversationMs: 5, busyMs: 20, busyRetryMs: 5 } }),
    channel: { id: "ch_1", kind: "telegram", settings: {} }, secrets: { token: TOKEN },
    ids: { conversation: (name) => `123456789:${/^g\d/.test(name) ? "-" : ""}${number(name)}`, sender: (name) => String(number(name)) },
    write: ({ conversation, sender, text }) => tell(conversation, sender, { text }),
    sound(how) {
      if (how === "unclear") return false;
      tell(where, String(number("c1")), how === "file" ? { audio: { file_id: "a" } } : { voice: { file_id: "v" }, ...(how === "forwarded" ? { forward_origin: { type: "hidden_user" } } : {}) });
      return true;
    },
    odd(conversation, sender) { tell(conversation, sender, { sticker: { file_id: "s" } }); return true; },
    takeOver() { service.on("getUpdates", () => ({ code: 409, description: "Conflict: terminated by other getUpdates request" })); return true; },
    offer(_kind, bytes) { const path = `files/${++files}`; service.keep(path, Buffer.alloc(bytes, 7)); return path; },
    handedOver: (ref) => service.handedOver(ref),
    arrived: () => [...texts],
    answerNext(answer) { next = answer === "later" ? { code: 429, description: "Too Many Requests", parameters: { retry_after: 1 } } : answer === "refused" ? { code: 400, description: "Bad Request: message is too long" } : { code: 502, description: "Bad Gateway" }; },
    hold() { let release!: () => void; held = new Promise<void>((resolve) => { release = resolve; }); return () => { held = null; release(); }; },
    groups: {
      account: "@caixa_bot",
      put: (group) => service.puts(chatOf(group), { status: "member" }),
      takeOut: (group) => service.puts(chatOf(group), { status: "kicked" }),
      enter(group, sender) { service.enters(chatOf(group), from(sender)); },
      move(group, to) { service.becomes(chatOf(group), chatOf(to)); return true; },
      let(group, { reads, writes }) {
        if (reads === "all") service.puts(chatOf(group), writes ? { status: "member" } : { status: "restricted", is_member: true, can_send_messages: false });
        return reads === "all";
      },
      write({ group, sender, text, calls, quoted }) {
        const called = `@caixa_bot ${text}`, reply = quoted && { message_id: ++last, date: 1_798_400_000, chat: { id: chatOf(group), type: "group" }, from: from(quoted.sender), text: quoted.text };
        service.says(chatOf(group), { message_id: ++last, from: from(sender), ...(calls ? { text: called, entities: [{ type: "mention", offset: 0, length: 10 }] } : { text }), ...(reply ? { reply_to_message: reply } : {}) });
        return String(last);
      },
    },
    end: () => service.check(),
  } satisfies ContractRig;
});

describe("in groups", () => {
  const GROUP = -55, SUPER = -100_123, there = `123456789:${GROUP}`;
  const word = (text: string, more: object = {}) => fake.says(GROUP, { message_id: 9, from: lia, text, ...more });
  const grouped = () => createTelegram({ fetch: fake.fetch, groups: true, times: { storeMs: 5, conversationMs: 0 } });
  const kinds = (got: Incoming[]) => got.map((news) => (news.is === "message" ? news.text : news.is));

  it("gets, with its privacy mode on, only what is said to it, and all once it is an administrator, with no new connection", async () => {
    const one = channel();
    await one.connect(undefined, grouped());
    fake.puts(GROUP, { status: "member" });
    expect(word("between ourselves")).toBe(false);
    expect(word("/ask@outro_bot", { entities: [{ type: "bot_command", offset: 0, length: 14 }] })).toBe(false);
    expect(word("/ask@caixa_bot", { entities: [{ type: "bot_command", offset: 0, length: 14 }] })).toBe(true);
    expect(word("and this?", { reply_to_message: { message_id: 3, from: { id: 123456789, is_bot: true }, text: "earlier" } })).toBe(true);
    await vi.waitFor(() => expect(kinds(one.got)).toEqual(["joined", "group", "/ask@caixa_bot", "and this?"]));
    expect(one.got[1]).toMatchObject({ reads: "mentioned", writes: true });
    expect(one.got.map((news) => news.is === "message" && news.mentioned)).toEqual([false, false, true, false]);
    fake.puts(GROUP, { status: "administrator" });
    expect(word("between ourselves")).toBe(true);
    await vi.waitFor(() => expect(one.got).toHaveLength(6));
    expect(one.got[4]).toMatchObject({ is: "group", reads: "all" });
    expect(one.got[5]).toMatchObject({ text: "between ourselves", mentioned: false });
    expect(called().filter((method) => method === "getMe")).toHaveLength(1);
  });

  it("asks at each opening whether the bot's privacy mode is off", async () => {
    const one = channel(), first = await one.connect(undefined, grouped());
    fake.puts(GROUP, { status: "member" });
    await vi.waitFor(() => expect(one.got.at(-1)).toMatchObject({ is: "group", reads: "mentioned" }));
    await first.close();
    fake.on("getMe", () => ({ result: { id: 123456789, is_bot: true, username: "caixa_bot", can_read_all_group_messages: true } }));
    await one.connect(undefined, grouped());
    fake.puts(GROUP, { status: "member" });
    await vi.waitFor(() => expect(one.got.at(-1)).toMatchObject({ is: "group", reads: "all" }));
  });

  it("stores that the bot came in and what it may do there before it goes on, or both come again", async () => {
    let fails = 0;
    const one = channel("ch_1", { receive: async (message) => { if (message.is === "group" && (fails += 1) === 1) throw new Error("full"); one.got.push(message); } });
    await one.connect(undefined, grouped());
    fake.puts(GROUP, { status: "member" });
    await vi.waitFor(() => expect(fake.waiting()).toBe(0));
    expect(one.got.map(({ is, id }) => [is, id])).toEqual([["joined", "j1"], ["joined", "j1"], ["group", "g1"]]);
  });

  it("learns from a refused message that the group has another id, and goes on there once the core says so", async () => {
    const one = channel(), connection = await one.connect(undefined, grouped()), answer = (conversation: string) => connection.send({ conversation, id: "m1", reply: true, text: "oi" });
    fake.puts(GROUP, { status: "member" });
    await vi.waitFor(() => expect(one.got).toHaveLength(2));
    // What Telegram tells of it by itself has not come yet.
    const quiet = new Promise<never>(() => {});
    fake.on("getUpdates", () => quiet);
    fake.becomes(GROUP, SUPER);
    expect(await answer(there)).toMatchObject({ is: "later" });
    expect(one.got.at(-1)).toEqual({ is: "moved", id: `v${SUPER}`, to: `123456789:${SUPER}`, at: expect.any(Number), conversation: { id: there, kind: "group" }, from: { id: "123456789" } });
    expect(await answer(`123456789:${SUPER}`)).toMatchObject({ is: "sent" });
  });

  it("is left by its own hand alone, and nothing else is changed", async () => {
    const one = channel(), connection = await one.connect(undefined, grouped());
    fake.puts(GROUP, { status: "member" });
    await vi.waitFor(() => expect(one.got).toHaveLength(2));
    expect(called()).not.toContain("leaveChat");
    expect(await connection.leave!(there)).toBe(true);
    await vi.waitFor(() => expect(one.got.at(-1)).toMatchObject({ is: "left", from: { id: "123456789" } }));
    expect(await connection.leave!(there), "again").toBe(true);
    expect(await connection.send({ conversation: there, id: "m1", reply: true, text: "oi" })).toEqual({ is: "refused", why: "blocked-by-them" });
    expect((await channel("ch_2").connect(undefined, createTelegram({ fetch: createFakeTelegram({ token: TOKEN }).fetch, groups: false }))).leave, "in none, it has none to leave").toBeUndefined();
  });
});

describe("sending through the connection", () => {
  it("puts the channel out when the token is no longer good, and sends nothing more", async () => {
    const one = channel(), connection = await one.connect(), message = { conversation: "123456789:7", id: "m1", reply: true, text: "oi" };
    fake.on("sendMessage", () => ({ code: 401, description: "Unauthorized" }));
    expect(await connection.send(message)).toMatchObject({ is: "later" });
    expect(one.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
    expect(await connection.send(message)).toMatchObject({ is: "later" });
    expect(called().filter((method) => method === "sendMessage")).toHaveLength(1);
  });
});

describe("a tap", () => {
  const question = (choices: string[], chat: object = { id: 7, type: "private" }) => ({ message_id: 30, date: 1_798_400_000, chat, from: { id: 123456789, is_bot: true }, text: "?", reply_markup: { inline_keyboard: choices.map((text, at) => [{ text, callback_data: String(at) }]) } });
  const taps = (more: object = {}) => fake.tell({ callback_query: { id: "q1", from: { ...lia, language_code: "pt-br" }, message: question(["Sim", "Não"]), data: "1", ...more } });
  const answers = () => fake.calls.filter(({ method }) => method === "answerCallbackQuery" || method === "editMessageReplyMarkup");

  it("is shown as taken, and its buttons go, only once it is stored", async () => {
    let let_go!: () => void;
    const storing = new Promise<void>((resolve) => { let_go = resolve; }), one = channel("ch_1", { receive: async (message) => { await storing; one.got.push(message); } });
    await one.connect();
    taps();
    await new Promise((done) => setTimeout(done, 40));
    expect(answers()).toEqual([]);
    let_go();
    await vi.waitFor(() => expect(answers()).toEqual([
      { method: "answerCallbackQuery", params: { callback_query_id: "q1", text: "Não" } }, { method: "editMessageReplyMarkup", params: { chat_id: 7, message_id: 30 } },
    ]));
    expect(one.got).toEqual([expect.objectContaining({ choice: "Não", replyTo: "30" })]);
  });

  it("shows at most what Telegram takes of a long choice, which arrives whole", async () => {
    const one = channel(), long = "ação ".repeat(60).trim();
    await one.connect();
    taps({ message: question([long]), data: "0" });
    await vi.waitFor(() => expect(answers()).toHaveLength(2));
    expect(one.got[0]).toMatchObject({ choice: long });
    expect(String(answers()[0]!.params.text).length).toBeLessThanOrEqual(200);
  });

  it("stays chosen, and what follows goes on, when Telegram does not take the answer", async () => {
    const one = channel();
    fake.on("answerCallbackQuery", () => ({ code: 400, description: "Bad Request: query is too old" }));
    fake.on("editMessageReplyMarkup", () => new Promise(() => {}));
    await one.connect();
    taps();
    says("next");
    await vi.waitFor(() => expect(one.got).toHaveLength(2));
    expect(one.got[0]).toMatchObject({ choice: "Não" });
    expect(one.states.at(-1)).toEqual({ is: "on" });
  });

  it("leaves the buttons of a group, where who tapped may not be who may answer", async () => {
    const one = channel();
    await one.connect();
    taps({ message: question(["Sim", "Não"], { id: -5, type: "group", title: "G" }) });
    await vi.waitFor(() => expect(answers()).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 20));
    expect(answers().map(({ method }) => method)).toEqual(["answerCallbackQuery"]);
  });

  it("that chooses nothing asks the person to write, in their language, and brings nothing", async () => {
    const one = channel();
    await one.connect();
    taps({ data: "9" });
    taps({ id: "q2", data: "9", from: lia });
    await vi.waitFor(() => expect(answers()).toHaveLength(2));
    expect(answers().map(({ params }) => params)).toEqual([
      { callback_query_id: "q1", text: "Este botão não funciona mais. Escreva a sua resposta.", show_alert: true }, { callback_query_id: "q2", text: "This button no longer works. Write your answer instead.", show_alert: true },
    ]);
    expect(one.got).toEqual([]);
    expect(warned).toEqual([]);
  });
});

describe("its words on the web", () => {
  const packs = ["en", "pt-br"].map((language) => JSON.parse(readFileSync(join(import.meta.dirname, `../../../src/locales/${language}.json`), "utf8")) as Record<string, string>);

  it("are there, by kind and field, for a screen that knows no kind", () => {
    const { kind, setup } = createTelegram({ fetch: fake.fetch });
    const wanted = ["name", "how", "note", "connected", ...setup.map(({ name }) => `field.${name}`), "refused.credentials", "refused.in-use"].map((one) => `messengers.kind.${kind}.${one}`);
    for (const pack of packs) {
      expect(wanted.filter((key) => !pack[key])).toEqual([]);
      expect(pack[`messengers.kind.${kind}.connected`]).toContain("{address}");
    }
    expect(packs[0]![wanted[1]!]).not.toBe(packs[1]![wanted[1]!]);
  });
});

describe("closing with a message on its way", () => {
  const out = (text: string) => ({ conversation: "123456789:7", id: "o-1", reply: true, text });

  it("lets it arrive, so that nobody sends it again, and lets no other go", async () => {
    const one = channel(), connection = await one.connect();
    let arrive!: () => void;
    fake.on("sendMessage", () => new Promise((resolve) => { arrive = () => resolve({ result: { message_id: 9 } }); }));
    const going = connection.send(out("on its way"));
    await vi.waitFor(() => expect(arrive).toBeDefined());
    const closing = connection.close();
    expect(await connection.send(out("too late"))).toMatchObject({ is: "later" });
    arrive();
    expect(await going).toEqual({ is: "sent", id: "9" });
    await closing;
    expect(fake.calls.filter(({ method }) => method === "sendMessage")).toHaveLength(1);
  });

  it("does not wait for long", async () => {
    driver = createTelegram({ fetch: fake.fetch, times: { goodbyeMs: 40 } });
    const connection = await channel().connect();
    fake.on("sendMessage", () => new Promise(() => {}));
    const going = connection.send(out("on its way"));
    await vi.waitFor(() => expect(called()).toContain("sendMessage"));
    await connection.close();
    expect(await going).toEqual({ is: "unknown" });
  });
});

describe("several who come in at once", () => {
  it("are each stored before the reading goes past them", async () => {
    const GROUP = -56, offered: string[] = [];
    let failing = true, at: (() => string | null) = () => null;
    const seen: (string | null)[] = [];
    const one = channel("ch_1", { receive: async (message) => {
      if (message.is !== "joined" || message.bot) return;
      seen.push(at());
      if (failing && offered.push(message.from.id) === 2) { failing = false; throw new Error("the disk is full"); }
    } });
    at = () => one.kept.point;
    await one.connect(undefined, createTelegram({ fetch: fake.fetch, groups: true, times: { storeMs: 5, conversationMs: 0 } }));
    fake.puts(GROUP, { status: "administrator" });
    await vi.waitFor(() => expect(one.kept.point).not.toBeNull());
    const before = one.kept.point!, next = (point: string) => point.split(":")[1];
    fake.says(GROUP, { message_id: 30, from: lia, new_chat_members: [7, 8, 9].map((id) => ({ id, is_bot: false, first_name: `P${id}` })) });
    await vi.waitFor(() => expect(next(one.kept.point!)).not.toBe(next(before)));
    expect(seen.length, "each was offered, one of them again").toBeGreaterThanOrEqual(4);
    expect(new Set(seen.map((point) => next(point!)))).toEqual(new Set([next(before)]));
  });
});

describe("who is out of reach", () => {
  const ANA = "123456789:7", word = (conversation = ANA, more: object = {}) => ({ conversation, id: "m1", reply: false, text: "oi", ...more });
  const sends = () => called().filter((method) => method.startsWith("send") && method !== "sendChatAction").length;

  it.each([
    ["blocked the bot", { code: 403, description: "Forbidden: bot was blocked by the user" }, "blocked-by-them"],
    ["never opened a conversation", { code: 403, description: "Forbidden: bot can't initiate conversation with a user" }, "blocked-by-them"],
    ["is not found", { code: 400, description: "Bad Request: chat not found" }, "gone"],
  ])("is tried once when they %s, and no more until they write", async (_, answer, why) => {
    const one = channel(), first = await one.connect(), refused = { is: "refused", why };
    fake.on("sendMessage", () => answer);
    expect(await first.send(word())).toEqual(refused);
    expect(await first.send(word())).toEqual(refused);
    expect(await first.send(word(ANA, { reply: true }))).toEqual(refused);
    await first.show(ANA, "typing");
    expect(called().filter((method) => method.startsWith("send"))).toEqual(["sendMessage"]);
    // Someone else is not held back, and it holds after the server starts again.
    fake.usual("sendMessage");
    expect(await first.send(word("123456789:8"))).toMatchObject({ is: "sent" });
    await first.close();
    const again = await one.connect();
    expect(await again.send(word())).toEqual(refused);
    expect(sends()).toBe(2);

    fake.writes(7);
    await vi.waitFor(() => expect(one.got).toHaveLength(1));
    expect(await again.send(word(ANA, { reply: true }))).toMatchObject({ is: "sent" });
    expect(sends()).toBe(3);
  });

  it("tells the core that they blocked the bot, and tries nothing until they write", async () => {
    const one = channel(), connection = await one.connect();
    fake.blocks(7);
    await vi.waitFor(() => expect(one.got.map(({ is }) => is)).toEqual(["blocked"]));
    expect(await connection.send(word())).toEqual({ is: "refused", why: "blocked-by-them" });
    expect(sends()).toBe(0);
  });

  it("imitates who Telegram does not let a bot reach", async () => {
    const connection = await channel().connect();
    fake.stranger(7);
    fake.blocks(8);
    for (const conversation of [ANA, "123456789:8"]) expect(await connection.send(word(conversation))).toEqual({ is: "refused", why: "blocked-by-them" });
  });

  it("is not told apart in a group, where the bot may be put back", async () => {
    const connection = await channel().connect(), group = word("123456789:-55");
    fake.on("sendMessage", () => ({ code: 403, description: "Forbidden: bot is not a member of the group chat" }));
    await connection.send(group);
    fake.usual("sendMessage");
    expect(await connection.send(group)).toMatchObject({ is: "sent" });
  });

  it("stays so when that cannot be written down, and nothing leaves when it cannot be read", async () => {
    const one = channel(), connection = await one.connect();
    vi.spyOn(one.session, "commit").mockImplementationOnce(() => { throw new Error("full"); });
    fake.stranger(7);
    await connection.send(word());
    expect(await connection.send(word())).toEqual({ is: "refused", why: "blocked-by-them" });
    expect(sends()).toBe(1);
    vi.spyOn(one.session, "read").mockImplementationOnce(() => { throw new Error("gone"); });
    expect(await connection.send(word("123456789:8"))).toMatchObject({ is: "later" });
    expect(sends()).toBe(1);
  });

  it("keeps a start waiting out a 429 where it holds no answer back", async () => {
    const connection = await channel().connect();
    fake.on("sendMessage", () => ({ code: 429, description: "Too Many Requests", parameters: { retry_after: 7 } }));
    expect(await connection.send(word())).toEqual({ is: "later", afterMs: 7_000, paced: true });
    expect(await connection.send(word(ANA, { reply: true }))).toEqual({ is: "later", afterMs: 7_000 });
    fake.usual("sendMessage");
    expect(await connection.send(word("123456789:8", { reply: true }))).toMatchObject({ is: "sent" });
  });
});
