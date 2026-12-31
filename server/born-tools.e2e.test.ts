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
import { api, fakeClaudeDump, fx, readJsonFileWhenReady, serverFetch, SERVER_DIR, useIndexServer } from "./testing/index-fixture.ts";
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

// Every list here is written out and compared whole, so that one tool more fails as one tool less does.
const MINIMUM = [
  "attach_file", "chat_folders", "close_thread", "list_threads", "memory_log", "memory_update", "post_to_thread", "rename_thread",
  "request_connection", "session_search", "set_main_thread", "show_draft", "show_widget", "skill_read", "start_thread",
  "tool_result_read", "what_changed",
];
/** What each connection adds on this server, which has no app hosting and no voice, research or mail account. */
const PAGES = ["page_links", "publish_page", "share", "show_html", "unpublish_page"];
const AUTOMATIONS = ["cancel_wait", "check_back", "delete_trigger", "event_flow", "list_waits", "trigger", "trigger_info", "wait_until"];
const DATA = ["decide", "extract"];
const IMAGES = ["edit_image", "generate_image", "generate_video"];
/** The person's DmzBot, connected to everything, with what its person manages. */
const DMZBOT = [
  ...MINIMUM, ...PAGES, ...AUTOMATIONS, ...DATA, ...IMAGES,
  "agent_link", "app_settings", "assignment_status", "burst", "coordinate_bots", "create_bot", "fill_login", "group_setup",
  "list_bots", "list_models", "list_room_targets", "list_rooms", "list_team_library", "list_team_setup",
  "list_unread_notifications", "manage_room", "mark_notifications_read", "mcp_server", "post_to_room", "propose_bot_deletion",
  "propose_model", "propose_profile", "propose_team_memory", "propose_team_setup", "request_credential", "request_sign_in",
  "retry_thread", "run_workflow", "select_computer", "skill_manage", "skills_list", "studio", "usage_limits", "workflow_edit",
];
const list = (...more: string[][]) => [...MINIMUM, ...more.flat()].toSorted();
const skillsNamed = (text: string) => SKILL_LINES.filter((line) => text.includes(line));
/** The whole of what one turn is handed: the servers beside the agents one, its tools and the connectable skills named. */
async function whole(bot: Bot) {
  const { servers, tools, text } = await handed(bot);
  return { servers, tools, skills: skillsNamed(text) };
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

/** A group the signed-in person answers for. */
async function group(name: string): Promise<string> {
  const unit = (await api("POST", "/api/org/units", { name })).body.unit.id as string;
  const me = (await api("GET", "/api/identity/me")).body.person.id as string;
  expect((await api("PUT", `/api/org/units/${unit}/people/${me}`, { role: "responsible" })).status).toBe(200);
  return unit;
}

describe("a bot nothing was connected to", () => {
  it("is handed the minimum, listed whole, and neither built-in skill", async () => {
    const got = await least();
    expect({ servers: got.servers, tools: got.tools }).toEqual({ servers: [], tools: MINIMUM });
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
  it("is handed what a package asks and someone said yes to, and nothing else", async () => {
    // The web is the engine's own tools: nothing of the agents server comes with it, and the browser is a server.
    expect(await whole(await imported(["web", "browser"], true))).toEqual({ servers: ["browser"], tools: MINIMUM, skills: [] });
  }, 120_000);

  it("is handed everything once everything is connected", async () => {
    const got = await whole(await born(() => api("POST", "/api/bots", withOnly({ name: "Whole", ...model }, ...(CONNECTION_IDS as readonly ConnectionId[])))));
    // What only its person's DmzBot has, whatever is connected to another bot: the rest is the same list.
    const dmzbotOnly = ["agent_link", "create_bot", "group_setup", "list_team_library", "list_team_setup", "list_unread_notifications", "manage_room", "mark_notifications_read", "propose_bot_deletion", "propose_team_setup", "retry_thread", "studio"];
    expect(got).toEqual({ servers: ["browser", "data"], tools: DMZBOT.filter((tool) => !dmzbotOnly.includes(tool)).toSorted(), skills: SKILL_LINES });
  }, 120_000);
});

describe("every other way a bot comes to be", () => {
  const SOURCE = ["pages", "automations", "browser"] as const;
  const fromSource = { servers: ["browser"], tools: list(PAGES, AUTOMATIONS), skills: [] };
  let source: Promise<Bot> | null = null;
  const original = () => (source ??= born(() => api("POST", "/api/bots", withOnly({ name: "Source", ...model }, ...SOURCE))));

  it("hands a copy what its source has", async () => {
    const copy = await born(async () => api("POST", "/api/bots", { copyOf: (await original()).id }));
    expect(copy.connections).toEqual(SOURCE);
    expect(await whole(copy)).toEqual(fromSource);
  }, 120_000);

  it("hands a bot restored from a backup what it had", async () => {
    await original();
    const file = (await api("POST", "/api/teams/export", { format: "backup" })).body;
    const before = new Set((await bots()).map((bot) => bot.id));
    const answer = await api("POST", "/api/teams/import", file);
    expect(answer.status, JSON.stringify(answer.body).slice(0, 400)).toBe(201);
    const restored = (await bots()).find((bot) => !before.has(bot.id) && bot.name === "Source 2")!;
    expect(restored.connections).toEqual(SOURCE);
    expect(await whole(restored)).toEqual(fromSource);
  }, 120_000);

  it("hands the person's DmzBot what the personal model gives it", async () => {
    const own = (await bots()).find((bot) => (bot as Bot & { defaultBot?: unknown }).defaultBot)!;
    expect(own.connections).toEqual(CONNECTION_IDS);
    expect(await whole(own)).toEqual({ servers: ["browser", "data"], tools: DMZBOT.toSorted(), skills: SKILL_LINES });
  }, 120_000);

  it.each([
    ["assistant", { servers: ["browser", "data"], tools: list(PAGES, AUTOMATIONS, DATA, IMAGES), skills: [SKILL_LINES[0]] }],
    ["social", { servers: [], tools: list(PAGES, AUTOMATIONS, IMAGES), skills: [SKILL_LINES[1]] }],
  ])("hands a new bot made from the %s model that model's list", async (id, expected) => {
    const made = await born(() => api("POST", "/api/bots", { name: `Ready ${id}`, model: id, ...model }));
    expect(await whole(made)).toEqual(expected);
  }, 120_000);

  it("hands a bot a group's coordinator creates the minimum, plus what it asked for", async () => {
    const unit = await group("Made here");
    const coordinator = await born(() => api("POST", "/api/bots", withOnly({ name: "Coordinator", ...model }, "setup", "teamwork", "pages")));
    expect((await api("PUT", `/api/bots/${coordinator.id}/unit`, { unitId: unit })).status).toBe(200);
    expect((await api("PUT", `/api/org/units/${unit}/coordinator`, { botId: coordinator.id })).status).toBe(200);
    const made: Bot[] = [];
    await handed(coordinator, async (token) => {
      for (const [name, connections] of [["Plain", undefined], ["With pages", ["pages"]]] as const) {
        made.push(await born(async () => {
          const res = await serverFetch("/api/internal/create-bot", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ name, role: "Helper", instructions: "Help.", ...(connections ? { connections } : {}) }) });
          return { status: res.status, body: await res.json() };
        }));
      }
    });
    expect(made.map((bot) => (bot as Bot & { unitId?: string }).unitId)).toEqual([unit, unit]);
    expect(await whole(made[0]!)).toEqual({ servers: [], tools: MINIMUM, skills: [] });
    expect(await whole(made[1]!)).toEqual({ servers: [], tools: list(PAGES), skills: [] });
  }, 120_000);

  // The spec counts a group's computer as given to whoever is in the group, so a package nobody said yes to has it too.
  it("hands a bot imported without a yes, in a group with a computer, that computer's tools", async () => {
    const unit = await group("With a computer");
    const made = await imported(["web"], false);
    expect(made.connections ?? []).toEqual([]);
    expect((await api("PUT", `/api/bots/${made.id}/unit`, { unitId: unit })).status).toBe(200);
    const requestId = "11111111-2222-4333-8444-555555555555", before = fx.managedBoatCreateMode;
    fx.managedBoatCreateMode = "success";
    try {
      expect((await api("PUT", "/api/config", { box: { token: "box_route" } })).status).toBe(200);
      expect((await api("POST", "/api/team-computers", { requestId, name: "Desk", acknowledgeCost: true })).status).toBe(201);
      expect((await api("PATCH", `/api/team-computers/${requestId}`, { unit, acknowledgeSharedAccess: true })).status).toBe(200);
      expect(await whole(made)).toEqual({ servers: ["computer"], tools: list(["reset_cloud_computer"]), skills: [] });
    } finally {
      fx.managedBoatCreateMode = before;
      await api("PUT", "/api/config", { box: { token: "" } });
    }
  }, 120_000);
});
