// "Delete group" on a real server with a fake engine and a fake Telegram (spec 2026-12-27-96, U2): the bot leaves, and
// nothing of the group is left in the server's data — not what was said, by anyone, nor its name or its members'.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
const GROUP = { id: -7_005_550_123, type: "group", title: "zzgrupo8812" }, OTHER = { id: -7_005_550_777, type: "group", title: "zzvizinho2204" };
const EVE = { id: 7_001_234_567, is_bot: false, first_name: "zzpessoa6631" }, BOT = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
const SAID = "zzdito5143", ANSWER = "zzresposta7702", THERE = "zzoutro3391", THERE_ANSWER = "zzretorno9954";

describe("a group that is deleted", () => {
  let folder: string, telegram: TelegramServer, server: IdentityServer, data = "", channel = "", number = 10;
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, server.ownerCookie(), {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}\n${tail()}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); return await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const now = () => Math.floor(Date.now() / 1000);
  const says = (chat: typeof GROUP, text: string) => telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat, from: EVE, text: `@caixa_bot ${text}`, entities: [{ type: "mention", offset: 0, length: 10 }] } });
  const inGroup = (chat: typeof GROUP) => telegram.fake.calls.filter(({ method, params }) => method === "sendMessage" && Number(params.chat_id) === chat.id);
  const groups = async () => ((await ok("GET", `/api/messengers/${channel}`)) as Any).groups as Any[];
  const named = async (title: string) => (await groups()).find((one) => one.name === title);
  // The server is running: what it removes between the listing and the reading (a -wal, a temporary) is no longer there.
  const unlessGone = <T>(read: () => T, gone: T): T => { try { return read(); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; return gone; } };
  const files = (dir: string): string[] => unlessGone(() => readdirSync(dir, { withFileTypes: true }), []).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []));
  /** Every file of the server's data that holds the word; what the fake engine was told is the test's own. */
  const holding = (word: string) => files(data).filter((file) => !file.endsWith("fake-claude-dump.json") && unlessGone(() => readFileSync(file).includes(word), false)).map((file) => file.slice(data.length + 1));

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-group-forget-"));
    writeFileSync(at("replies.json"), JSON.stringify({ [SAID]: ANSWER, [THERE]: THERE_ANSWER }));
    telegram = await startTelegram(TOKEN, { groups: true });
    server = await startIdentityServer({ ...telegram.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json") }, { features: { singleLine: true } });
    const bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { bot } });
    const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
    channel = made.id;
    await studio({ op: "change_link", channel, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: { token: TOKEN } });
    await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${channel}`)).toMatchObject({ state: "on" }); }, WAIT);
    for (const chat of [GROUP, OTHER]) {
      telegram.fake.tell({ my_chat_member: { chat, from: EVE, date: now(), old_chat_member: { user: BOT, status: "left" }, new_chat_member: { user: BOT, status: "member" } } });
      await vi.waitFor(async () => { expect(await named(chat.title), tail()).toMatchObject({ state: "pending" }); }, WAIT);
      const { id, revision } = (await named(chat.title))!;
      await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot], tools: [] });
    }
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
    says(GROUP, `${SAID} what are the hours?`);
    says(OTHER, `${THERE} and yours?`);
    await vi.waitFor(() => { expect([inGroup(GROUP).length, inGroup(OTHER).length], tail()).toEqual([1, 1]); }, WAIT);
    await server.restart((dataDir) => { data = dataDir; });
    await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${channel}`)).toMatchObject({ state: "on" }); }, WAIT);
  }, 300_000);
  afterAll(async () => { await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("has the bot leave, and leaves in no byte what was said there, its name or who spoke", async () => {
    for (const word of [SAID, ANSWER]) expect(holding(word), word).not.toEqual([]);
    const { id, revision } = (await named(GROUP.title))!;
    await studio({ op: "forget_messenger_group", group: id, revision });
    expect(telegram.fake.calls.some(({ method, params }) => method === "leaveChat" && Number(params.chat_id) === GROUP.id)).toBe(true);
    expect((await groups()).map(({ name }) => name)).toEqual([OTHER.title]);
    // Asked again, it does not fail.
    await studio({ op: "forget_messenger_group", group: id, revision });
    await vi.waitFor(() => {
      for (const word of [SAID, ANSWER, GROUP.title]) expect(holding(word), `${word}\n${tail()}`).toEqual([]);
    }, WAIT);
    // Who spoke there also spoke in the other group, whose rows keep them.
    expect(holding(THERE), THERE).not.toEqual([]);
    expect(holding(THERE_ANSWER), THERE_ANSWER).not.toEqual([]);
    const count = (file: string, sql: string) => { const db = new DatabaseSync(join(data, file), { readOnly: true }); try { return Number(db.prepare(sql).get()!.n); } finally { db.close(); } };
    expect(count("messengers.db", "SELECT count(*) AS n FROM group_members"), "group_members").toBe(1);
    expect(count("work-lines.db", "SELECT count(*) AS n FROM lines WHERE origin = 'group'"), "group lines").toBe(1);
  }, 240_000);

  it("is a new one when the bot is put there again", async () => {
    telegram.fake.tell({ my_chat_member: { chat: GROUP, from: EVE, date: now(), old_chat_member: { user: BOT, status: "left" }, new_chat_member: { user: BOT, status: "member" } } });
    await vi.waitFor(async () => { expect(await named(GROUP.title), tail()).toMatchObject({ state: "pending", revision: 0 }); }, WAIT);
  }, 240_000);

  // Telegram answers nothing but errors, so the channel is down, until `back`.
  it("goes at once while the channel is down, and the bot leaves when it is back, keeping nothing said meanwhile", async () => {
    const LATE = "zzatraso4417", leaves = () => telegram.fake.calls.filter(({ method, params }) => method === "leaveChat" && Number(params.chat_id) === OTHER.id).length;
    const broken = () => ({ code: 500, description: "Internal Server Error" });
    for (const method of ["getUpdates", "getMe"] as const) telegram.fake.on(method, broken);
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`) as Any).state, tail()).not.toBe("on"); }, WAIT);
    const { id, revision } = (await named(OTHER.title))!;
    const preview = await ok("POST", "/api/studio/preview", { operations: [{ op: "forget_messenger_group", group: id, revision }] });
    expect(JSON.stringify(preview)).toContain("when the channel is back");
    await studio({ op: "forget_messenger_group", group: id, revision });
    expect((await groups()).map(({ name }) => name)).not.toContain(OTHER.title);
    expect(leaves()).toBe(0);
    await vi.waitFor(() => { for (const word of [THERE, THERE_ANSWER, OTHER.title]) expect(holding(word), `${word}\n${tail()}`).toEqual([]); }, WAIT);
    // It survives the server starting again.
    await server.restart();
    const meanwhile = now() - 1;
    for (const method of ["getUpdates", "getMe"] as const) telegram.fake.usual(method);
    // With nothing heard from the group: being back is enough.
    await vi.waitFor(() => { expect(leaves(), tail()).toBeGreaterThan(0); }, WAIT);
    telegram.fake.tell({ message: { message_id: number += 1, date: meanwhile, chat: OTHER, from: EVE, text: `@caixa_bot ${LATE} still there?`, entities: [{ type: "mention", offset: 0, length: 10 }] } });
    await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
    expect((await groups()).map(({ name }) => name)).not.toContain(OTHER.title);
    expect(holding(LATE)).toEqual([]);
    expect(holding(OTHER.title)).toEqual([]);
    const count = () => { const db = new DatabaseSync(join(data, "messengers.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM group_leaves WHERE left_at IS NULL").get()!.n); } finally { db.close(); } };
    await vi.waitFor(() => { expect(count(), tail()).toBe(0); }, WAIT);
  }, 280_000);

  // The last thing decided holds: a leaving owed to a channel that is down is called off by authorizing the group again,
  // and one that is carried out leaves the group as out.
  it("calls off the leaving owed by a group authorized again, and shows as out one the bot left once back", async () => {
    const left = () => telegram.fake.calls.filter(({ method, params }) => method === "leaveChat" && Number(params.chat_id) === GROUP.id).length;
    const broken = () => ({ code: 500, description: "Internal Server Error" }), was = left();
    const bot = ((await ok("GET", "/api/bots?messages=0")).bots as Any[]).find((one) => one.name === "sales")!.id;
    const decide = async (op: string, more: object = {}) => { const { id, revision } = (await named(GROUP.title))!; await studio({ op, group: id, revision, ...more }); };
    const activate = () => decide("activate_messenger_group", { mode: "called", bots: [bot], tools: [] });
    const down = async () => {
      for (const method of ["getUpdates", "getMe"] as const) telegram.fake.on(method, broken);
      await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`) as Any).state, tail()).not.toBe("on"); }, WAIT);
    };
    const back = async () => {
      for (const method of ["getUpdates", "getMe"] as const) telegram.fake.usual(method);
      await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`) as Any).state, tail()).toBe("on"); }, WAIT);
    };
    await activate();
    // Taken out and refused alike: either one owes the leaving while the channel is down.
    for (const decision of ["take_out_messenger_group", "refuse_messenger_group"]) {
      await down();
      await decide(decision);
      await activate();
      await back();
      const since = now();
      await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
      const heard = inGroup(GROUP).length;
      says(GROUP, "are you still there?");
      await vi.waitFor(() => { expect(inGroup(GROUP).length, tail()).toBeGreaterThan(heard); }, WAIT);
      expect([left(), (await named(GROUP.title))!.state], decision).toEqual([was, "active"]);
    }

    await down();
    await decide("take_out_messenger_group");
    await back();
    await vi.waitFor(async () => { expect([left(), (await named(GROUP.title))!.state], tail()).toEqual([was + 1, "out"]); }, WAIT);
  }, 280_000);

  // Authorized with the request to leave already sent, the bot leaves all the same: the group says why it is out.
  it.each(["with its channel back", "with its channel up"])("says why a group authorized while the bot was leaving is out, %s", async (how) => {
    const bot = ((await ok("GET", "/api/bots?messages=0")).bots as Any[]).find((one) => one.name === "sales")!.id;
    const decide = async (op: string, more: object = {}) => { const { id, revision } = (await named(GROUP.title))!; await studio({ op, group: id, revision, ...more }); };
    const activate = () => decide("activate_messenger_group", { mode: "called", bots: [bot], tools: [] });
    const putBack = async () => {
      // Telegram tells the second alone, and what is of the second the bot left in is let go as late.
      const since = now();
      await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
      telegram.fake.tell({ my_chat_member: { chat: GROUP, from: EVE, date: now(), old_chat_member: { user: BOT, status: "left" }, new_chat_member: { user: BOT, status: "member" } } });
    };
    const stands = async (state: string, why: true | undefined) => { await vi.waitFor(async () => { const one = (await named(GROUP.title))!; expect([one.state, one.leftWhileAuthorized], tail()).toEqual([state, why]); }, WAIT); };
    await putBack();
    await stands("pending", undefined);
    await activate();
    const owed = how === "with its channel back";
    if (owed) {
      for (const method of ["getUpdates", "getMe"] as const) telegram.fake.on(method, () => ({ code: 500, description: "Internal Server Error" }));
      await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`) as Any).state, tail()).not.toBe("on"); }, WAIT);
    }
    let release: (() => void) | undefined;
    telegram.fake.on("leaveChat", () => new Promise((answer) => { release = () => answer({ result: true }); }));
    let taking = decide("take_out_messenger_group");
    if (owed) {
      await taking;
      for (const method of ["getUpdates", "getMe"] as const) telegram.fake.usual(method);
      taking = Promise.resolve();
    }
    await vi.waitFor(() => { expect(release, tail()).toBeDefined(); }, WAIT);
    await activate();
    await stands("active", undefined);
    release!();
    await taking;
    telegram.fake.usual("leaveChat");
    await stands("out", true);
    // Put there again, it waits for a decision like any other, with nothing left of why it was out.
    await putBack();
    await stands("pending", undefined);
  }, 280_000);
});
