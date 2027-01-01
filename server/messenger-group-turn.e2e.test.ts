// A bot called in a group of Telegram, on a real server with a fake engine and a fake Telegram (spec 2026-12-27-96, sections
// 4 and 5): it answers there, confined whoever called it; what is marked for the group is done only for who may, with their
// yes outside it; and nothing the connection answered reaches the group.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`, PLANTED = "PLANTED-4471";
const GROUP = { id: -7_005_550_123, type: "group", title: "Harbour crew" };
const EVE = { id: 7_001_234_567, is_bot: false, first_name: "Eve" }, ANA = { id: 7_002_222_222, is_bot: false, first_name: "Ana" };
const BOT = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };

describe("a bot called in a group", () => {
  let folder: string, telegram: TelegramServer, server: IdentityServer, owner: string, ana: string, bot: string, channel: string, token = "", number = 10;
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const ok = async (method: string, path: string, body?: unknown, who = owner) => {
    const answer = (await server.answer(method, path, who, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const now = () => Math.floor(Date.now() / 1000);
  const says = (from: typeof EVE, text: string): number => {
    telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: GROUP, from, text: `@caixa_bot ${text}`, entities: [{ type: "mention", offset: 0, length: 10 }] } });
    return number;
  };
  const sent = () => telegram.fake.calls.filter(({ method }) => method === "sendMessage").map(({ params }) => ({ to: Number(params.chat_id), text: String(params.text), more: JSON.stringify(params) }));
  const inGroup = () => sent().filter(({ to }) => to === GROUP.id);
  const dump = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Any;
  /** What the turn's own tools were started with, behind the gate that narrows them. */
  const own = (): Record<string, string> => { const { env } = dump().mcpConfig.mcpServers.agents; return JSON.parse(env.DMZ_GATE_UPSTREAM).env; };
  const internal = async (path: string, body?: object) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: answer.status, body: await answer.json() as { text?: string; error?: string; code?: string } };
  };
  const hold = () => { rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true }); }, letGo = () => writeFileSync(at("release"), "");
  const turnOf = async (words: string) => {
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), tail()).toContain(words); }, WAIT);
    token = own().DMZ_COMMS_TOKEN!;
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-group-turn-"));
    writeFileSync(at("tools.json"), JSON.stringify([{ name: "find_client", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }, { name: "save_order", inputSchema: { type: "object" } }]));
    writeFileSync(at("result.txt"), PLANTED);
    writeFileSync(at("replies.json"), JSON.stringify({ "opening hours": "We open at nine.", "has ended": "It was done." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    telegram = await startTelegram(TOKEN, { groups: true });
    server = await startIdentityServer({
      ...telegram.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, {
      features: { singleLine: true },
      mcpServers: { crm: { command: process.execPath, args: [fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url))], env: { FAKE_MCP_TOOLS_FILE: at("tools.json"), FAKE_MCP_CALL_FILE: at("called.json"), FAKE_MCP_RESULT_FILE: at("result.txt") } } },
    });
    owner = server.ownerCookie(); ana = server.cookieFor([]);
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    await ok("PUT", "/api/resource-grants/mcp/crm", { scope: "bots", bots: [bot] });
    await ok("PATCH", `/api/bots/${bot}`, { mcpServers: ["crm"] });
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { bot } });
    const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
    channel = made.id;
    await studio({ op: "change_link", channel, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
    const { email } = (await ok("GET", "/api/identity/me", undefined, ana)).person;
    await server.restart((dataDir) => server.database((db) => {
      const row = randomUUID(), seal = readSeal(dataDir)!, idOf = (one: string) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(one)!.id);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "telegram", seal.refOf("telegram", String(ANA.id)), idOf(email), sealSender(seal, "person", row, { id: String(ANA.id), name: "Ana" }), idOf("owner@example.test"), Date.now());
    }));
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await ok("GET", `/api/messengers/${channel}`)).revision, fields: { token: TOKEN } });
    await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${channel}`)).toMatchObject({ state: "on" }); }, WAIT);
    const member = (status: string) => ({ user: BOT, status });
    telegram.fake.tell({ my_chat_member: { chat: GROUP, from: EVE, date: now(), old_chat_member: member("left"), new_chat_member: member("member") } });
    const group = async () => ((await ok("GET", `/api/messengers/${channel}`)) as Any).groups[0] as Any;
    await vi.waitFor(async () => { expect(await group(), tail()).toMatchObject({ name: GROUP.title, state: "pending" }); }, WAIT);
    const { id, revision } = await group();
    await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot], tools: [{ bot, connection: "crm", mark: "act" }] });
    expect(await group()).toMatchObject({ state: "active", mode: "called", bots: [bot], tools: [{ connection: "crm", mark: "act" }] });
    // Telegram dates a message by the second, and what is of the second it was let in counts as from before.
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
  }, 300_000);
  // A test that stops halfway leaves its turn held, and the group takes one at a time.
  afterEach(() => letGo());
  afterAll(async () => { letGo(); await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("answers who is from outside in the group, over their message, with nothing of its own to use", async () => {
    const asked = says(EVE, "what are the opening hours?");
    await vi.waitFor(() => { expect(inGroup().map(({ text }) => text), tail()).toEqual([expect.stringContaining("We open at nine.")]); }, WAIT);
    expect(inGroup()[0]!.more, "it quotes what it answers").toContain(String(asked));
    const { mcpConfig, ...rest } = dump(), told = JSON.stringify(rest);
    expect(Object.keys(mcpConfig.mcpServers)).toEqual(["agents"]);
    // Security: the engine is told to leave its own command, file, search and helper tools out, so none is there to load.
    const argv = rest.argv as string[], off = argv[argv.indexOf("--disallowedTools") + 1]!.split(",");
    expect(off).toEqual(expect.arrayContaining(["Bash", "Read", "Write", "Edit", "Glob", "Grep", "WebSearch", "WebFetch", "Agent"]));
    // Of the two tools of a messenger, the one of a talk with one person has no place there.
    expect(own().DMZ_MESSENGER_GROUP).toBe("1");
    expect(own()).not.toHaveProperty("DMZ_MESSENGER");
    expect(told, "no folder of the server, and no files").not.toMatch(/shared folder|working folder/);
    expect(sent().filter(({ to }) => to !== GROUP.id)).toEqual([]);
  }, 240_000);

  it("writes to the server's log nothing of what a person typed or a group said", async () => {
    const before = inGroup().length, logged = () => server.output().split("\n").filter((line) => line.startsWith(`[dmz-turn] bot=${bot} `)).length;
    const had = logged();
    rmSync(server.dumpPath, { force: true });
    const [{ threadId }] = ((await ok("GET", "/api/bots")).bots as Any[]).find(({ id }) => id === bot)!.tasks;
    await ok("POST", `/api/bots/${bot}/messages`, { text: "PERSONWORD-7781 opening hours?", threadId });
    await vi.waitFor(() => { expect(logged(), tail()).toBeGreaterThan(had); }, WAIT);
    // The line comes before the engine writes its dump, which would then cover the one of the next turn.
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), tail()).toContain("PERSONWORD-7781"); }, WAIT);
    says(EVE, "GROUPWORD-7782 what are the opening hours?");
    await vi.waitFor(() => { expect(inGroup().length, tail()).toBe(before + 1); }, WAIT);
    expect(server.output()).not.toMatch(/PERSONWORD-7781|GROUPWORD-7782/);
  }, 240_000);

  it("does nothing through a connection for who is from outside, nor for anyone what is not opened there", async () => {
    const before = inGroup().length;
    hold();
    says(EVE, "hold-eve save my order");
    await turnOf("hold-eve");
    expect((await internal("group-connections", { action: "call", connection: "crm", tool: "save_order", arguments: {} })).body.text).toMatch(/^Not done/);
    expect((await internal("group-connections", { action: "list" })).body.text).toMatch(/^Not done/);
    for (const path of ["threads", "session-search?q=x", "lines"]) expect(await internal(path), path).toMatchObject({ status: 403, body: { code: "not_in_group" } });
    expect(await internal("coordinate-bots", { botIds: [bot], message: "x" })).toMatchObject({ status: 403, body: { code: "not_in_group" } });
    // Asked all the same, with the turn's own token: commands, files, the browser, the computer, rooms, searches and memory.
    for (const path of ["vm-exec", "attach-file", "post-to-room", "post-to-thread", "messenger", "research/search", "share", "team-memory", "memory/log"]) {
      expect(await internal(path, {}), path).toMatchObject({ status: 403, body: { code: "not_in_group" } });
    }
    // The browser and the computer are refused before that: the turn was never given them.
    for (const path of ["browser/mcp", "computer/mcp"]) expect((await internal(path, {})).status, path).toBe(403);
    letGo();
    await vi.waitFor(() => { expect(inGroup().length, tail()).toBe(before + 1); }, WAIT);
    expect(existsSync(at("called.json"))).toBe(false);
  }, 240_000);

  it("does it for who may once they say yes outside the group, which only learns that it was done", async () => {
    const before = inGroup().length;
    hold();
    says(ANA, "hold-ana save my order");
    await turnOf("hold-ana");
    expect((await internal("group-connections", { action: "list" })).body.text, "under act only there is nothing to read").toMatch(/save_order(?!.*find_client)/);
    expect((await internal("group-connections", { action: "call", connection: "crm", tool: "find_client", arguments: {} })).body.text).toMatch(/^Not done/);
    expect((await internal("group-connections", { action: "call", connection: "crm", tool: "save_order", arguments: { client: "Rui" } })).body.text).toContain("confirmation");
    expect(existsSync(at("called.json")), "not before the yes").toBe(false);
    const cards = async () => {
      const mine = ((await ok("GET", "/api/bots", undefined, ana)).bots as Any[]).find(({ id }) => id === bot)!, found: { threadId: string; card: Any }[] = [];
      for (const { threadId } of mine.tasks as { threadId: string }[]) for (const { card } of (await ok("GET", `/api/threads/${threadId}/messages?limit=50`, undefined, ana)).messages as Any[]) if (card?.groupRequest) found.push({ threadId, card });
      return found;
    };
    await vi.waitFor(async () => { expect(await cards(), tail()).toHaveLength(1); }, WAIT);
    const [{ threadId, card }] = await cards() as [{ threadId: string; card: Any }];
    for (const shown of [GROUP.title, "Front", "save_order", "Rui"]) expect(card.subtitle).toContain(shown);
    letGo();
    await ok("POST", `/api/threads/${threadId}/respond`, { requestId: card.requestId, behavior: "allow" }, ana);
    await vi.waitFor(() => { expect(inGroup().slice(before).at(-1)?.text, tail()).toContain("It was done."); }, WAIT);
    expect(JSON.parse(readFileSync(at("called.json"), "utf8"))).toMatchObject({ name: "save_order", arguments: { client: "Rui" } });
    expect(readFileSync(server.dumpPath, "utf8")).not.toContain(PLANTED);
    expect(JSON.stringify(telegram.fake.calls)).not.toContain(PLANTED);
    expect(server.output()).not.toContain(PLANTED);
    telegram.fake.check();
  }, 240_000);

  it("closes the question that waits once who manages the channel undoes the link of who asked", async () => {
    const chat = { id: ANA.id, type: "private" };
    telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat, from: ANA, text: "what are the opening hours?" } });
    await vi.waitFor(() => { expect(sent().filter(({ to }) => to === ANA.id).map(({ text }) => text).join(), tail()).toContain("We open at nine."); }, WAIT);
    const id = server.database((db) => String(db.prepare("SELECT person_id FROM messenger_people").get()!.person_id));
    hold();
    says(ANA, "hold-again save my order");
    await turnOf("hold-again");
    expect((await internal("group-connections", { action: "call", connection: "crm", tool: "save_order", arguments: { client: "Bia" } })).body.text).toContain("confirmation");
    const asked = async () => {
      const mine = ((await ok("GET", "/api/bots", undefined, ana)).bots as Any[]).find((one) => one.id === bot)!, found: Any[] = [];
      for (const { threadId } of mine.tasks as { threadId: string }[]) for (const { card } of (await ok("GET", `/api/threads/${threadId}/messages?limit=50`, undefined, ana)).messages as Any[]) if (card?.groupRequest && card.subtitle.includes("Bia")) found.push(card);
      return found;
    };
    await vi.waitFor(async () => { expect(await asked(), tail()).toHaveLength(1); }, WAIT);
    expect((await asked())[0]!.expired).toBeUndefined();
    letGo();
    await ok("DELETE", `/api/messengers/${channel}/people/${id}`);
    await vi.waitFor(async () => { expect((await asked())[0]!, tail()).toMatchObject({ expired: true }); }, WAIT);
  }, 240_000);
});
