// What a bot's turn may call on the real server in server mode (ADR 0012): the turn's bearer is the only way in, and each
// route asks for its own permission of whoever asked and of the bot's owner.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AGENTS_ENV_HEADER } from "../routes/own-mcp-http-path.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string; threadId?: string };
type Answer = { status: number; body: Record<string, unknown> };
type Room = { id: string; threadId: string };

const KEY = "synthetic-testing-key-0123456789abcdef";

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-internal-routes-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release, DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup", "automations", "teamwork", "browser", "pages", "computer"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function newRoom(): Promise<Room> {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${randomUUID().slice(0, 6)}`, memberIds: [bot.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.group as Room;
}

/** The bearer of the turn this line starts. The fake engine holds the turn open until `settle`. */
async function started(say: () => Promise<{ status: number }>, text: string): Promise<Launch> {
  expect((await say()).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token, DMZ_THREAD_ID: threadId } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token!, threadId };
}
const ask = (room: Room, cookie: string, text: string) =>
  started(() => server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() }), text);

async function call(launch: Launch, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const res = await fetch(`${launch.url}${path}`, {
    method, headers: { ...(launch.token ? { authorization: `Bearer ${launch.token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  try { return { status: res.status, body: JSON.parse(text) as Record<string, unknown> }; } catch { return { status: res.status, body: {} }; }
}

async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await call(launch, "GET", "/api/internal/agents")).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}

const REFUSED = (permission: string) => ({ status: 403, body: { code: "agent_permission", permission, errorKey: "serverError.agents.permission", errorParams: { permission } } });

describe("a turn a member asked for", () => {
  let launch: Launch;
  beforeAll(async () => { launch = await ask(await newRoom(), ana, "count the chairs"); }, 60_000);
  afterAll(async () => { await settle(launch); }, 60_000);

  it("does what chatting allows, and is refused what the member may not do, by name", async () => {
    expect((await call(launch, "GET", "/api/internal/agents")).status).toBe(200);
    expect(await call(launch, "POST", "/api/internal/create-room", { name: "X", memberBotIds: [bot.id] })).toMatchObject(REFUSED("rooms.create"));
    expect(await call(launch, "POST", "/api/internal/pages/publish", {})).toMatchObject(REFUSED("publish.create"));
    expect(await call(launch, "POST", "/api/internal/vm-exec", { command: "true" })).toMatchObject(REFUSED("bots.trust"));
  });

  it("is asked for what its body would do, where the body decides", async () => {
    const post = (path: string, body: object) => call(launch, "POST", `/api/internal/${path}`, body);
    const found = await post("app-settings", { action: "find", query: "model" });
    expect([found.status, String(found.body.text).slice(0, 40)]).toEqual([200, "No setting you can change matches \"model"]);
    expect(await post("app-settings", { action: "get", id: "bots.defaultModel" })).toMatchObject(REFUSED("providers.manage"));
    expect(await post("app-settings", { action: "get", id: "profile.email" })).toMatchObject(REFUSED("server.manage"));
    expect((await post("mcp-servers", { action: "list" })).status).toBe(200);
    expect(await post("mcp-servers", { action: "add", name: "docs", url: "https://docs.example/mcp" })).toMatchObject(REFUSED("connectors.manage"));
    expect(await post("trigger-requests", { action: "create", kind: "webhook", webhook: {} })).toMatchObject(REFUSED("routines.create"));
    expect(await post("share", { action: "publish" })).toMatchObject(REFUSED("publish.create"));
    expect(await post("share", { action: "export" })).toMatchObject(REFUSED("bots.manage"));
    expect(await post("team-setup-requests", { plan: { reason: "Hands", operations: [{ action: "create", key: "a", fields: { name: "Atlas" } }] } })).toMatchObject(REFUSED("bots.create"));
    for (const path of ["profile-requests", "model-requests"]) expect(await post(path, { changes: { title: "Counts" }, reason: "Because" })).toMatchObject(REFUSED("bots.manage"));
    // A room's memory is its readers' to add to (2026-12-17-28); memory-room-member.e2e.test.ts has what stays with bots.manage.
    for (const path of ["memory", "memory/log"]) expect((await post(path, { action: "append", text: "The hall has nine chairs." })).status).toBe(200);
  });

  it("is refused the same way through the HTTP MCP transport: the route behind it checks its own permission", async () => {
    const tool = (name: string, args: unknown) => call(launch, "POST", "/api/internal/mcp-http/agents", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      { accept: "application/json", [AGENTS_ENV_HEADER]: Buffer.from(JSON.stringify({ DMZ_BOT_ID: bot.id, DMZ_TEAM_TOOLS: "1" })).toString("base64url") });
    const refused = await tool("create_room", { name: "Launch", member_bot_ids: [bot.id], bulletin: "Ship it." });
    expect(refused.status).toBe(200);
    expect(JSON.stringify(refused.body)).toContain("This action needs the permission rooms.create");
    expect(refused.body.result).toMatchObject({ isError: true });
    expect((await call({ ...launch, token: "made-up" }, "POST", "/api/internal/mcp-http/agents", { jsonrpc: "2.0", id: 1, method: "initialize" })).status).toBe(401);
  });

  it("is the only way in: not this machine, not a signed-in person, and no route off or without a line", async () => {
    expect((await call({ ...launch, token: "" }, "GET", "/api/internal/agents")).status).toBe(401);
    expect((await server.answer("GET", "/api/internal/agents", owner)).status).toBe(401);
    expect(await call(launch, "POST", "/api/internal/made-up", {})).toMatchObject({ status: 403, body: { code: "route_undeclared" } });
  });

  it("leaves the bearer of the engine's hooks nothing but its hook", async () => {
    const tokens = join(dirname(server.dumpPath), "hook-tokens");
    const hooks = readdirSync(tokens).map((name) => readFileSync(join(tokens, name, "token"), "utf8").trim());
    expect(hooks.length).toBeGreaterThan(0);
    for (const token of hooks) {
      for (const [method, path] of [["GET", "agents"], ["POST", "create-room"], ["POST", "memory"], ["POST", "browser/mcp"]] as const) {
        expect([path, (await call({ ...launch, token }, method, `/api/internal/${path}`, method === "POST" ? {} : undefined)).status]).toEqual([path, 403]);
      }
      expect((await call({ ...launch, token }, "POST", "/api/internal/hook", {})).status).toBe(200);
    }
  });
});

describe("what is already saved on the server", () => {
  it("decides too: whether a trigger is a routine, and whether a server runs a program", async () => {
    const made = await server.answer("POST", "/api/routines", owner, {}, { name: "Count", botId: bot.id, prompt: "Count the chairs.", schedule: { type: "cron", expression: "0 9 1 * *", timeZone: "UTC" } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const routine = (made.body.routine ?? made.body) as { id: string };
    for (const one of [{ name: "files", command: "files-mcp" }, { name: "docs", url: "https://docs.example/mcp" }]) expect((await server.answer("POST", "/api/mcp/servers", owner, { "content-type": "application/json" }, one)).status).toBeLessThan(300);

    const launch = await ask(await newRoom(), server.cookieFor(["routines.create", "connectors.manage"]), "count the shelves");
    const remove = (triggerId: string) => call(launch, "POST", "/api/internal/trigger-requests", { fromBotId: bot.id, fromThreadId: launch.threadId, action: "delete", triggerId });
    expect((await remove(routine.id)).body.code).toBeUndefined();
    expect(await remove("made-up")).toMatchObject(REFUSED("webhooks.create"));
    const signOut = (name: string) => call(launch, "POST", "/api/internal/mcp-servers", { action: "sign_out", name });
    expect((await signOut("docs")).body.code).toBeUndefined();
    expect(await signOut("files")).toMatchObject(REFUSED("bots.trust"));
    await settle(launch);
  }, 120_000);
});

describe("a turn a member asked for in a conversation of their own", () => {
  it("keeps notes there, and changes the bot only when it is theirs", async () => {
    const diego = server.cookieFor(["bots.create"]);
    const own = (await server.answer("POST", "/api/bots", diego, {}, withOnly({ name: "Ledger" }, "setup", "automations", "teamwork", "browser", "pages", "computer"))).body.bot as { id: string };
    const privately = async (cookie: string, who: { id: string }, text: string) => {
      const opened = await server.answer("POST", `/api/bots/${who.id}/tasks`, cookie, {}, { title: "Alone" });
      const { threadId } = opened.body.task as { threadId: string };
      return started(() => server.answer("POST", `/api/bots/${who.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() }), text);
    };
    const anas = await privately(ana, bot, "remember the lamps");
    const saved = await call(anas, "POST", "/api/internal/memory", { action: "append", text: "The lamps are green." });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(await call(anas, "POST", "/api/internal/profile-requests", { changes: { title: "Counts" }, reason: "Because" })).toMatchObject(REFUSED("bots.manage"));
    await settle(anas);

    const diegos = await privately(diego, own, "count the coins");
    const change = (changes: object) => call(diegos, "POST", "/api/internal/profile-requests", { fromBotId: own.id, fromThreadId: diegos.threadId, changes, reason: "It counts" });
    const changed = await change({ title: "Counts coins" });
    expect(changed.status, JSON.stringify(changed.body)).toBe(201);
    expect(await change({ cwd: folder })).toMatchObject(REFUSED("bots.manage"));
    expect(await call(diegos, "POST", "/api/internal/profile-requests", { forBotId: bot.id, changes: { title: "Counts" }, reason: "Because" })).toMatchObject(REFUSED("bots.manage"));
    await settle(diegos);
  }, 180_000);
});

describe("a turn the owner asked for", () => {
  it("passes the permissions, and the bot's own settings still refuse it", async () => {
    const launch = await ask(await newRoom(), owner, "count the tables");
    const note = { action: "append", text: "The hall has nine tables." };
    const saved = await call(launch, "POST", "/api/internal/memory", note);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await settle(launch);

    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, { memoryEnabled: false })).status).toBe(200);
    const fenced = await ask(await newRoom(), owner, "count the lamps");
    const refused = await call(fenced, "POST", "/api/internal/memory", note);
    expect(refused).toMatchObject({ status: 403, body: { code: "bot_limit", errorParams: { tool: "memory_update" } } });
    await settle(fenced);
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, { memoryEnabled: true })).status).toBe(200);
  }, 180_000);
});

describe("the test route that makes a turn's bearer", () => {
  const mint = async (url: string, threadId: string, key?: string) =>
    call({ url, token: "" }, "POST", "/api/testing/internal-capability", { botId: bot.id, threadId }, key === undefined ? {} : { "x-dmzbot-test-capability": key });

  it("names whoever wrote the conversation's last line as who asked, and only with the launcher's key", async () => {
    const room = await newRoom();
    const first = await ask(room, ana, "count the doors");
    await settle(first);
    for (const key of [undefined, "made-up", `${KEY}x`]) expect((await mint(first.url, room.threadId, key)).status).toBe(404);

    const anas = await mint(first.url, room.threadId, KEY);
    expect(anas.status, JSON.stringify(anas.body)).toBe(201);
    expect(await call({ url: first.url, token: String(anas.body.token) }, "POST", "/api/internal/create-room", {})).toMatchObject(REFUSED("rooms.create"));

    const other = await newRoom();
    await settle(await ask(other, owner, "count the windows"));
    const owners = await mint(first.url, other.threadId, KEY);
    const passed = await call({ url: first.url, token: String(owners.body.token) }, "POST", "/api/internal/create-room", {});
    expect(passed.body.code, JSON.stringify(passed)).toBeUndefined();
    // Nobody wrote in this one: the turn is nobody's, whatever the key.
    const silent = await newRoom();
    const nobodys = await mint(first.url, silent.threadId, KEY);
    expect(await call({ url: first.url, token: String(nobodys.body.token) }, "POST", "/api/internal/create-room", {})).toMatchObject(REFUSED("rooms.create"));
  }, 180_000);
});

describe("the credential a conversation's turns carry", () => {
  it("is honoured only while a turn runs, and is retired on Stop, a lower approval level and bot deletion", async () => {
    const made = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Vesta" }, "setup", "automations", "teamwork", "browser", "pages", "computer"))).body.bot as { id: string; threadId: string };
    const conversation = `/api/bots/${made.id}/tasks/${made.threadId}`;
    const line = (text: string) => started(() => server.answer("POST", `/api/bots/${made.id}/messages`, owner, {}, { text, threadId: made.threadId, sendId: randomUUID() }), text);
    const agents = async (launch: Launch) => (await call(launch, "GET", "/api/internal/agents")).status;
    rmSync(release, { force: true });

    const first = await line("first question");
    expect(await agents(first)).toBe(200);
    await settle(first);

    const second = await line("second question");
    expect(second.token).toBe(first.token);
    expect(await agents(second)).toBe(200);
    expect((await server.answer("POST", `/api/bots/${made.id}/interrupt`, owner, {}, { threadId: made.threadId })).status).toBe(200);
    expect(await agents(second)).toBe(401);

    const restarted = await line("start again");
    expect(restarted.token).not.toBe(second.token);
    expect([await agents(second), await agents(restarted)]).toEqual([401, 200]);
    await settle(restarted);

    expect((await server.answer("PATCH", conversation, owner, {}, { approvalMode: "edits" })).status).toBe(200);
    const raised = await line("edit freely");
    await settle(raised);
    expect((await server.answer("PATCH", conversation, owner, {}, { approvalMode: "ask" })).status).toBe(200);
    const lowered = await line("ask first now");
    expect(lowered.token).not.toBe(raised.token);
    expect([await agents(raised), await agents(lowered)]).toEqual([401, 200]);

    expect((await server.answer("DELETE", `/api/bots/${made.id}`, owner)).status).toBe(200);
    expect(await agents(lowered)).toBe(401);
  }, 120_000);
});

describe("a team setup card", () => {
  it("is approved only by a person allowed to manage bots and change bots' trust, and says so", async () => {
    // Coordinating a group is what gives the bot the team setup tools.
    const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Hands" })).body.unit as { id: string }).id;
    const me = ((await server.answer("GET", "/api/identity/me", owner)).body.person as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${unit}/people/${me}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${bot.id}/unit`, owner, {}, { unitId: unit })).status).toBe(200);
    expect((await server.answer("PUT", `/api/org/units/${unit}/coordinator`, owner, {}, { botId: bot.id })).status).toBe(200);
    const maker = server.cookieFor(["bots.create", "bots.manage"]);
    const instances = (await server.answer("GET", "/api/instances", owner)).body.instances as { instanceId: string; models: { default: string } }[];
    const room = await newRoom();
    const launch = await ask(room, maker, "add a helper");
    const asked = await call(launch, "POST", "/api/internal/team-setup-requests", { plan: { reason: "Hands", operations: [{ action: "create", key: "a", fields: { name: "Chairkeeper", title: "Helper", soul: "Count chairs.", modelSelection: { instanceId: instances[0]!.instanceId, model: instances[0]!.models.default } } }] } });
    expect(asked.status, JSON.stringify(asked.body)).toBeLessThan(300);
    await settle(launch);
    const shown = await server.answer("GET", `/api/threads/${room.threadId}/messages`, maker);
    const card = (shown.body.messages as { card?: { requestId?: string; teamSetupRequest?: unknown } }[]).find((message) => message.card?.teamSetupRequest)!.card!;
    const answered = await server.answer("POST", `/api/threads/${room.threadId}/respond`, maker, {}, { requestId: card.requestId, behavior: "allow" });
    expect(answered).toMatchObject({ status: 403, body: { error: "Only a person allowed to manage bots and change bots' trust can approve team setup or deletion." } });
  }, 90_000);
});
