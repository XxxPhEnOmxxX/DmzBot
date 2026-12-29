// The life of a group a bot takes part in, on a real server with a fake engine (spec 2026-12-27-96, sections 1, 8 and 9):
// taken out with work under way, put back, under another id, answered by an operator, left by an admin; and a channel
// that is connected with another account.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { MessengerGroupView } from "../shared/messengers.ts";
import type { LineView } from "../shared/work-lines.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
const GROUP = -7_005_550_123, NEXT = -1_007_005_550_999, EVE = { id: 7_001_234_567, is_bot: false, first_name: "Eve" };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What both servers are asked in the same way. */
function asker(server: () => IdentityServer, channel: () => string) {
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server().answer(method, path, server().ownerCookie(), {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); return await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const groups = async () => ((await ok("GET", `/api/messengers/${channel()}`)) as { groups: MessengerGroupView[] }).groups;
  const group = async () => (await groups())[0]!;
  const until = (state: string) => vi.waitFor(async () => { expect(await group(), server().output().slice(-2_500)).toMatchObject({ state }); }, WAIT);
  const activate = async (bot: string) => {
    const { id, revision } = await group();
    await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot], tools: [] });
    // Telegram dates a message by the second, and what is of the second it was let in counts as from before.
    const since = Math.floor(Date.now() / 1000);
    await vi.waitFor(() => { expect(Math.floor(Date.now() / 1000)).toBeGreaterThan(since); }, WAIT);
  };
  const notices = async (words: string) => ((await ok("GET", "/api/inbox")).rows as { text: string }[]).filter(({ text }) => text.includes(words)).length;
  return { ok, studio, groups, group, until, activate, notices };
}

describe("a group a bot is in", () => {
  let folder: string, telegram: TelegramServer, server: IdentityServer, bot: string, channel: string, number = 10;
  const { ok, studio, groups, group, until, activate, notices } = asker(() => server, () => channel);
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const calls = (method: string, chat: number) => telegram.fake.calls.filter((one) => one.method === method && Number(one.params.chat_id) === chat);
  const said = (chat: number) => calls("sendMessage", chat).map(({ params }) => String(params.text));
  const says = (text: string, chat = GROUP) => {
    telegram.fake.tell({ message: { message_id: number += 1, date: Math.floor(Date.now() / 1000), chat: { id: chat, type: chat === GROUP ? "group" : "supergroup", title: "Harbour crew" }, from: EVE, text: `@caixa_bot ${text}`, entities: [{ type: "mention", offset: 0, length: 10 }] } });
  };
  const reached = (words: string) => vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), tail()).toContain(words); }, WAIT);
  const line = async () => ((await ok("GET", `/api/bots/${bot}/lines`)).lines as LineView[]).find(({ origin }) => origin === "group")!.id;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-group-moves-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "opening hours": "We open at nine.", "still there": "Here again.", "new place": "In the new place.", "back to you": "The bot again." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    telegram = await startTelegram(TOKEN, { groups: true });
    server = await startIdentityServer({
      ...telegram.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    const { email } = (await ok("GET", "/api/identity/me")).person, me = ((await ok("GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${me}`] });
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { bot } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Any[];
    channel = made!.id;
    await studio({ op: "change_link", channel, revision: made!.revision, link: made!.links[0].id, permissions: ["reply-direct", "groups"] });
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: { token: TOKEN } });
    await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${channel}`)).toMatchObject({ state: "on" }); }, WAIT);
    telegram.fake.puts(GROUP, { status: "member" });
    await until("pending");
    await activate(bot);
  }, 300_000);
  afterAll(async () => { writeFileSync(at("release"), ""); await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("ends what it was doing there once it is taken out, and says so once to who answers for it", async () => {
    says("hold-one, please");
    await reached("hold-one");
    await vi.waitFor(() => { expect(calls("sendChatAction", GROUP).length, "whoever called it sees that it works").toBeGreaterThan(0); }, WAIT);
    says("opening hours?");
    await pause(1_000);
    telegram.fake.puts(GROUP, { status: "left" });
    await until("out");
    await vi.waitFor(async () => { expect((await ok("GET", "/api/bots")).bots.find(({ id }: Any) => id === bot).busy ?? false, tail()).toBe(false); }, WAIT);
    writeFileSync(at("release"), "");
    await pause(4_000);
    expect(said(GROUP), "neither what ran nor what waited behind it").toEqual([]);
    expect(await notices("is no longer in the group")).toBe(1);
  }, 240_000);

  it("waits for another decision when it is put back, and then goes on in the same conversation", async () => {
    const was = await line();
    telegram.fake.puts(GROUP, { status: "member" });
    await until("pending");
    expect(await group(), "as it was before").toMatchObject({ mode: "called" });
    says("opening hours?");
    await pause(3_000);
    expect(said(GROUP)).toEqual([]);
    await activate(bot);
    says("still there?");
    await vi.waitFor(() => { expect(said(GROUP), tail()).toEqual([expect.stringContaining("Here again.")]); }, WAIT);
    expect(await line()).toBe(was);
  }, 240_000);

  it("goes on in a group that has another id now, with what was decided and the same conversation", async () => {
    const [before, was, had] = [await group(), await line(), said(GROUP).length];
    // Telegram may say so first when something is sent: the answer waits, and leaves in the new one.
    telegram.fake.on("sendMessage", ({ params }) => (Number(params.chat_id) === GROUP ? { code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: NEXT } } : { result: { message_id: number += 100 } }));
    says("is this the new place?");
    await vi.waitFor(() => { expect(said(NEXT), tail()).toEqual([expect.stringContaining("In the new place.")]); }, WAIT);
    expect(JSON.stringify(calls("sendMessage", GROUP).at(-1)!.params), "what it answers is a message of the old one").toContain("reply_parameters");
    expect(JSON.stringify(calls("sendMessage", NEXT)[0]!.params)).not.toContain("reply_parameters");
    telegram.fake.usual("sendMessage");
    // Then it tells of it on both sides, which is nothing new.
    telegram.fake.becomes(GROUP, NEXT);
    await vi.waitFor(() => { expect(telegram.fake.waiting()).toBe(0); }, WAIT);
    says("still there?", NEXT);
    await vi.waitFor(() => { expect(said(NEXT).slice(1), tail()).toEqual([expect.stringContaining("Here again.")]); }, WAIT);
    expect((await groups()).map(({ id, state, mode, bots }) => ({ id, state, mode, bots }))).toEqual([{ id: before.id, state: "active", mode: "called", bots: [bot] }]);
    expect([await line(), said(GROUP).length], "but for the one try").toEqual([was, had + 1]);
    expect(await notices("is no longer in the group"), "it left nothing").toBe(1);
  }, 240_000);

  it("is silent while an operator answers there under their own name, and goes on when it is given back", async () => {
    const id = await line(), had = said(NEXT).length, act = (action: string) => ok("POST", `/api/bots/${bot}/lines/${id}/actions`, { action });
    await act("take");
    says("who is this?", NEXT);
    await pause(3_000);
    expect(said(NEXT).length).toBe(had);
    await ok("POST", `/api/bots/${bot}/lines/${id}/reply`, { text: "On Monday.", sendId: randomUUID() });
    await vi.waitFor(() => { expect(said(NEXT).slice(had), tail()).toEqual([expect.stringMatching(/\S[^]*\nOn Monday\.$/)]); }, WAIT);
    await act("return");
    says("back to you", NEXT);
    await vi.waitFor(() => { expect(said(NEXT).slice(had + 1), tail()).toEqual([expect.stringContaining("The bot again.")]); }, WAIT);
    expect(readFileSync(server.dumpPath, "utf8"), "it knows what was said meanwhile").toContain("On Monday.");
  }, 240_000);

  it("is stopped there while Telegram does not let it leave, and out once it does, with no notice of what an admin did", async () => {
    const takeOut = async () => { const { id, revision } = await group(); await studio({ op: "take_out_messenger_group", group: id, revision }); };
    telegram.fake.on("leaveChat", () => ({ code: 500, description: "Internal Server Error" }));
    await takeOut();
    await vi.waitFor(() => { expect(calls("leaveChat", NEXT).length).toBeGreaterThan(0); }, WAIT);
    await until("stopped");
    const had = said(NEXT).length;
    says("opening hours?", NEXT);
    await pause(3_000);
    expect(said(NEXT).length).toBe(had);
    telegram.fake.usual("leaveChat");
    await takeOut();
    await until("out");
    expect(await notices("is no longer in the group")).toBe(1);
    telegram.fake.check();
  }, 240_000);
});

describe("a channel connected with another account", () => {
  let folder: string, server: IdentityServer, bot: string, channel: string;
  const { ok, studio, group, until, activate, notices } = asker(() => server, () => channel), at = (name: string) => join(folder, name);
  const feed = (what: object) => { appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, ...what })}\n`); };
  const news = (what: object) => { feed({ news: { id: randomUUID(), at: Date.now(), conversation: { id: "crew", kind: "group", name: "Harbour crew" }, from: { id: "eve", name: "Eve" }, ...what } }); };
  const connectAs = async (account: string) => {
    const now = async () => (await ok("GET", `/api/messengers/${channel}`)) as Any;
    feed({ be: account });
    await pause(500);
    if ((await now()).state === "on") await ok("POST", `/api/messengers/${channel}/disconnect`, { revision: (await now()).revision });
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await now()).revision, fields: {} });
    await vi.waitFor(async () => { expect(await now()).toMatchObject({ state: "on" }); }, WAIT);
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-group-account-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "opening hours": "We open at nine." }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"),
    }, { features: { singleLine: true } });
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    await studio({ op: "add_channel", kind: "simulated", name: "Office", place: { at: "company" }, bot: { bot } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Any[];
    channel = made!.id;
    await studio({ op: "change_link", channel, revision: made!.revision, link: made!.links[0].id, permissions: ["reply-direct", "groups"] });
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("is out of every group of the one before, and tells of the account and not of each group", async () => {
    const out = () => { try { return readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((one) => JSON.parse(one) as { conversation: string; text: string }).filter(({ conversation }) => conversation === "crew").map(({ text }) => text); } catch { return []; } };
    const asks = () => { news({ is: "message", text: "opening hours?", forwarded: false, mentioned: true, ownNumber: false }); };
    await connectAs("+5511977770001");
    news({ is: "joined", bot: true });
    await until("pending");
    await activate(bot);
    asks();
    await vi.waitFor(() => { expect(out(), server.output().slice(-2_500)).toEqual([expect.stringContaining("We open at nine.")]); }, WAIT);

    await connectAs("+5511977770002");
    await until("out");
    asks();
    await pause(3_000);
    expect([out().length, await notices("is no longer in the group")]).toEqual([1, 0]);
    news({ is: "joined", bot: true });
    await until("pending");
    expect(await group()).toMatchObject({ mode: "called" });
  }, 240_000);
});
