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

type Launch = { url: string; token: string };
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
  bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" })).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function newRoom(): Promise<Room> {
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${randomUUID().slice(0, 6)}`, memberIds: [bot.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  return made.body.group as Room;
}

/** The bearer of the turn this line starts. The fake engine holds the turn open until `settle`. */
async function ask(room: Room, cookie: string, text: string): Promise<Launch> {
  expect((await server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token! };
}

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
    expect(await call(launch, "POST", "/api/internal/app-settings", { action: "find" })).toMatchObject(REFUSED("server.manage"));
  });

  it("is refused the same way through the HTTP MCP transport: the route behind it checks its own permission", async () => {
    const tool = (name: string, args: unknown) => call(launch, "POST", "/api/internal/mcp-http/agents", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      { accept: "application/json", [AGENTS_ENV_HEADER]: Buffer.from(JSON.stringify({ DMZ_BOT_ID: bot.id, DMZ_CHIEF_OF_STAFF: "1" })).toString("base64url") });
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
    expect(await call(launch, "POST", "/api/internal/phone/claim", {})).toMatchObject({ status: 404, body: { code: "server_mode" } });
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
    expect(refused).toMatchObject({ status: 403, body: { error: "Memory is disabled for this bot." } });
    expect(refused.body.code).toBeUndefined();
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
