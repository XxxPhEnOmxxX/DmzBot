// What the engine is handed for a bot, however the bot came to be (2026-12-27-89): the whole list, read off the tool
// server it is given to start. Against the whole server with a fake engine, since only the assembled turn proves it.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { beforeAll, describe, expect, it } from "vitest";

import { CONNECTION_IDS, type ConnectionId } from "../shared/connections.ts";
import { withOnly } from "./testing/bot-with-everything.ts";
import { api, fakeClaudeDump, readJsonFileWhenReady, serverFetch, SERVER_DIR, useIndexServer } from "./testing/index-fixture.ts";
import { activateGroup } from "./testing/fixture-fetch.ts";

// A turn stays open until it is interrupted: what a bot calls while it runs is called with that turn's own credential.
useIndexServer({ env: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: join(tmpdir(), `dmz-born-tools-never-${process.pid}`) } });

const model = { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, requireAvailableModel: true };
/** How the turn's prompt names each of the two skills that come only by a connection. */
const SKILL_LINES = ["- dmzbot-docs: ", "- social-posts: "];
// The installation has a browser to give, so that a bot goes without it for want of the connection alone.
beforeAll(async () => {
  expect((await api("PATCH", "/api/config", { features: { browser: true }, browserEngine: { engine: "chrome" } })).status).toBe(200);
}, 60_000);

type Bot = { id: string; name: string; threadId: string; connections?: string[] };

const bots = async () => (await api("GET", "/api/bots")).body.bots as Bot[];
/** The bot the call `make` adds. */
async function born(make: () => Promise<{ status: number; body: any }>): Promise<Bot> {
  const before = new Set((await bots()).map((bot) => bot.id));
  const answer = await make();
  expect([200, 201], JSON.stringify(answer.body).slice(0, 400)).toContain(answer.status);
  const added = (await bots()).filter((bot) => !before.has(bot.id));
  expect(added.length).toBeGreaterThan(0);
  return added[0]!;
}

/** Everything one turn of the bot hands the engine: its tools by server, the engine's own left out, and the dump as text. */
async function handed(bot: Bot, whileRunning?: (token: string) => Promise<void>) {
  rmSync(fakeClaudeDump, { force: true });
  const sent = await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "What can you do?" });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await expect.poll(() => existsSync(fakeClaudeDump), { timeout: 15_000 }).toBe(true);
  const dump = (await readJsonFileWhenReady(fakeClaudeDump, 15_000)) as { mcpConfig: { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> } };
  const { agents, ...others } = dump.mcpConfig.mcpServers;
  await whileRunning?.(agents!.env.DMZ_COMMS_TOKEN!);
  const child = spawn(agents!.command, agents!.args, { env: { ...process.env, ...agents!.env }, stdio: "pipe" });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const request = async (id: number, method: string) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "engine", version: "1" } } })}\n`);
    return JSON.parse((await lines.next()).value as string);
  };
  try {
    await request(1, "initialize");
    const tools = ((await request(2, "tools/list")).result.tools as { name: string }[]).map((tool) => tool.name).toSorted();
    return { servers: Object.keys(others).toSorted(), tools, text: readFileSync(fakeClaudeDump, "utf8") };
  } finally {
    child.kill("SIGKILL");
    await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  }
}

let minimum: Promise<Awaited<ReturnType<typeof handed>>> | null = null;
const least = () => (minimum ??= born(() => api("POST", "/api/bots", { name: "Least", ...model })).then(handed));

const teamFile = (needs: readonly string[]) => {
  const file = JSON.parse(readFileSync(join(SERVER_DIR, "..", "shared", "package-fixtures", "full-team.v2.json"), "utf8"));
  file.package.agents[0].needs = needs;
  return file;
};
async function imported(needs: readonly string[], yes: boolean): Promise<Bot> {
  const file = teamFile(needs), name = file.package.agents[0].name as string, key = file.package.agents[0].key as string;
  const before = new Set((await bots()).map((bot) => bot.id));
  const answer = await api("POST", `/api/teams/import${yes ? `?needs=${encodeURIComponent(JSON.stringify({ [key]: needs }))}` : ""}`, file);
  expect(answer.status, JSON.stringify(answer.body).slice(0, 400)).toBe(201);
  for (const unit of (await api("GET", "/api/org")).body.units as { id: string }[]) {
    await activateGroup(async (method, path, body) => api(method, path, body) as never, unit.id).catch(() => {});
  }
  return (await bots()).find((bot) => !before.has(bot.id) && bot.name.startsWith(name))!;
}

describe("a bot nothing was connected to", () => {
  it("is handed the minimum, listed whole, and neither built-in skill", async () => {
    const got = await least();
    expect({ servers: got.servers, tools: got.tools }).toMatchInlineSnapshot(`
      {
        "servers": [],
        "tools": [
          "attach_file",
          "chat_folders",
          "close_thread",
          "list_threads",
          "memory_log",
          "memory_update",
          "post_to_thread",
          "rename_thread",
          "request_connection",
          "session_search",
          "set_main_thread",
          "show_draft",
          "show_widget",
          "skill_read",
          "start_thread",
          "tool_result_read",
          "what_changed",
        ],
      }
    `);
    for (const line of SKILL_LINES) expect(got.text).not.toContain(line);
  }, 120_000);

  it.each([
    ["by a bot that creates it", async () => {
      const lead = (await bots()).find((bot) => (bot as Bot & { defaultBot?: unknown }).defaultBot)!;
      let made: Bot | undefined;
      await handed(lead, async (token) => {
        made = await born(async () => {
          const res = await serverFetch("/api/internal/create-bot", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ name: "Made", role: "Helper", instructions: "Help." }) });
          return { status: res.status, body: await res.json() };
        });
      });
      return made!;
    }],
    ["from a package nobody said yes to", () => imported(["web", "browser", "computer"], false)],
  ] as const)("is handed exactly that when made %s", async (_, make) => {
    const got = await handed(await make()), minimal = await least();
    expect(got.servers).toEqual(minimal.servers);
    // What its place in a team adds (a teammate, a coordinator) is not a connection: it is named below, never silently.
    expect(got.tools).toEqual(minimal.tools);
    for (const line of SKILL_LINES) expect(got.text).not.toContain(line);
  }, 120_000);
});

describe("a tool nobody connected", () => {
  it("is refused when the bot calls its route by name, the computer's among them", async () => {
    const answers: unknown[] = [];
    await handed(await born(() => api("POST", "/api/bots", { name: "Caller", ...model })), async (token) => {
      for (const [method, path, body] of [["GET", "computer/select"], ["POST", "mcp-servers", { action: "list" }]] as const) {
        const res = await serverFetch(`/api/internal/${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
        answers.push([path, res.status, ((await res.json()) as { code?: string }).code]);
      }
    });
    expect(answers).toEqual([["computer/select", 403, "bot_limit"], ["mcp-servers", 403, "bot_limit"]]);
  }, 120_000);
});

describe("a bot with connections", () => {
  it("is handed more for what a package asks and someone said yes to, and never the computer unless connected", async () => {
    const got = await handed(await imported(["web", "browser"], true));
    expect(got.servers).toContain("browser");
    expect(got.servers).not.toContain("computer");
    for (const name of ["select_computer", "vm_exec", "reset_cloud_computer"]) expect(got.tools).not.toContain(name);
  }, 120_000);

  it("is handed the computer's tools once the computer is connected, and the built-in skills once they are", async () => {
    const got = await handed(await born(() => api("POST", "/api/bots", withOnly({ name: "Whole", ...model }, ...(CONNECTION_IDS as readonly ConnectionId[])))));
    expect(got.tools).toEqual(expect.arrayContaining([...(await least()).tools, "select_computer"]));
    expect(got.servers).toMatchInlineSnapshot(`
      [
        "browser",
        "data",
      ]
    `);
    for (const line of SKILL_LINES) expect(got.text).toContain(line);
  }, 120_000);
});
