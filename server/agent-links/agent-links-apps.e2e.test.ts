// A link that releases an app for reading (2026-12-13-14, L6a), on a real server with a loopback Composio project and a
// fake engine that holds its turns open. Bruno releases his calendar to Ana: the turn that answers her mounts only his own
// apps bridge, reads the calendar on his account, writes and reaches nothing else, and is cut the moment he undoes.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startFakeComposioProject, type FakeComposioProject } from "../testing/fake-composio-project.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bridge = { command: string; args: string[]; env: Record<string, string> };
type Bot = { id: string; threadId: string; defaultBot?: { person?: string }; tasks?: Array<{ busy?: boolean }> };
type Dump = { prompt: unknown; mcpConfig?: { mcpServers: Record<string, Bridge> } };

/** One tool call through a mounted connected-apps bridge, started as the engine would start it. */
async function call(bridge: Bridge, name: string, args: Record<string, unknown>) {
  const child = spawn(bridge.command, ["--experimental-strip-types", "--no-warnings", ...bridge.args], { env: { ...process.env, ...bridge.env }, stdio: "pipe" });
  const frames: Array<{ id?: number }> = [];
  createInterface({ input: child.stdout }).on("line", (line) => frames.push(JSON.parse(line)));
  const rpc = async (id: number, method: string, params: unknown) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    await expect.poll(() => frames.some((frame) => frame.id === id), { timeout: 20_000 }).toBe(true);
    return frames.find((frame) => frame.id === id)!;
  };
  try {
    await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    return JSON.stringify(await rpc(2, "tools/call", { name, arguments: args }));
  } finally { child.kill(); }
}
const run = (bridge: Bridge, ...slugs: string[]) => call(bridge, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: slugs.map((tool_slug) => ({ tool_slug, arguments: {} })) });

describe("a link that releases the calendar for reading", () => {
  let server: IdentityServer;
  let fake: FakeComposioProject;
  let ana: string, bruno: string, anas: Bot, brunos: Bot, brunosUser: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-apps-"));
  const gate = join(dir, "finish");
  const dump = join(dir, "spawn.json");
  const dumps = () => readdirSync(dir).filter((name) => name.startsWith("spawn.json."))
    .sort((a, b) => statSync(join(dir, a)).mtimeMs - statSync(join(dir, b)).mtimeMs).map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as Dump);
  const turnWith = async (text: string, also: (one: Dump) => boolean = () => true) => {
    let found: Dump | undefined;
    await vi.waitFor(() => {
      found = dumps().findLast((one) => JSON.stringify(one.prompt).includes(text) && also(one));
      expect(found, `no engine was given "${text}"`).toBeDefined();
    }, { timeout: 40_000, interval: 100 });
    return found!;
  };
  const botsOf = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[];
  const dmzBot = async (cookie: string) => (await botsOf(cookie)).find((bot) => bot.defaultBot)!;
  const fresh = async (cookie: string, bot: Bot) => {
    const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title: "Links" });
    return { ...bot, threadId: (made.body.task as { threadId: string }).threadId };
  };
  /** A person asks in their own DmzBot chat; the engine holds the turn. */
  async function asks(cookie: string, bot: Bot, text: string) {
    writeFileSync(gate, "");
    await vi.waitFor(async () => {
      expect([...await botsOf(ana), ...await botsOf(bruno)].flatMap((one) => (one.tasks ?? []).filter((task) => task.busy))).toEqual([]);
    }, { timeout: 40_000, interval: 200 });
    rmSync(gate, { force: true });
    for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.")) rmSync(join(dir, name), { force: true });
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { threadId: bot.threadId, text, sendId: `send-${text.replaceAll(/\W/g, "-")}-0001` })).status).toBeLessThan(300);
    const env = (await turnWith(text)).mcpConfig!.mcpServers.agents!.env;
    const post = async (path: string, body: unknown) => {
      const res = await fetch(`${env.DMZ_HARNESS_URL}${path}`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, text: JSON.stringify(await res.json().catch(() => ({}))) };
    };
    return {
      link: (args: Record<string, unknown>) => post("/api/internal/agent-links", args),
      hand: (message: string) => post("/api/internal/coordinate-bots", { botIds: [brunos.id], message, consult: true }),
      finish: () => writeFileSync(gate, ""),
    };
  }

  beforeAll(async () => {
    fake = await startFakeComposioProject("ak_fake_project");
    fake.respond = (user, slug) => ({ successful: true, data: { as: user, slug, events: "CALENDAR_MARKER" } });
    server = await startIdentityServer({
      DMZ_TEST_BOT_BOX_KEY: "TestOnly_link-apps_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
      DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api,
      FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284",
    });
    const owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper })).status).toBeLessThan(300);
    expect((await server.answer("PATCH", "/api/config", owner, {}, { composio: { apiKey: "ak_fake_project" } })).status).toBe(200);
    ana = server.cookieFor(["bots.create", "connections.own"]);
    bruno = server.cookieFor(["bots.create", "connections.own"]);
    anas = await dmzBot(ana);
    brunos = await dmzBot(bruno);
    expect((await server.answer("POST", "/api/team/my-connections/apps/googlecalendar/connect", bruno, {}, {})).status).toBe(200);
    brunosUser = fake.links.at(-1)!.user;
    fake.connect(brunosUser, "googlecalendar");
    fake.connect(brunosUser, "gmail");
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); await fake?.close(); rmSync(dir, { recursive: true, force: true }); });

  it("reads the released calendar on the granting person's account, and nothing else, until it is undone", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno");
    const invited = await inviting.link({ action: "invite", with: brunoEmail });
    expect(invited.status, invited.text).toBe(200);
    inviting.finish();

    const accepting = await asks(bruno, brunoNew, "Accept Ana, the calendar only");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    const accepted = await accepting.link({ action: "accept", link: id, use: ["googlecalendar"] });
    expect(accepted.status, accepted.text).toBe(200);
    expect(JSON.stringify((await server.answer("GET", `/api/threads/${brunoNew.threadId}/messages`, bruno)).body)).toContain("can now also READ");
    accepting.finish();

    const asking = await asks(ana, anaNew, "Ask Bruno's agent when they are free");
    expect((await asking.hand("LINK-REQUEST: when are you free?")).status).toBeLessThan(300);
    const attendant = await turnWith("LINK-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"));
    const mounted = attendant.mcpConfig!.mcpServers;
    expect(Object.keys(mounted).filter((name) => name !== "ogb")).toEqual(["own_apps"]);

    expect(await run(mounted.own_apps!, "GOOGLECALENDAR_EVENTS_LIST")).toContain("CALENDAR_MARKER");
    expect(fake.toolCalls.map((done) => [done.user, ...done.slugs])).toEqual([[brunosUser, "GOOGLECALENDAR_EVENTS_LIST"]]);
    for (const slugs of [["GOOGLECALENDAR_CREATE_EVENT"], ["GMAIL_FETCH_EMAILS"], ["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_DELETE_EVENT"]]) {
      expect(await run(mounted.own_apps!, ...slugs)).toContain("only read what the link releases");
    }
    expect(await call(mounted.own_apps!, "COMPOSIO_MANAGE_CONNECTIONS", { toolkits: ["gmail"] })).not.toContain("CALENDAR_MARKER");
    expect(fake.toolCalls).toHaveLength(1);

    // Undone in the middle of the turn: the very next call reaches nothing.
    server.database((db) => db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1, ended_by = granted_by WHERE id = ?").run(id));
    expect(await run(mounted.own_apps!, "GOOGLECALENDAR_EVENTS_LIST")).not.toContain("CALENDAR_MARKER");
    expect(fake.toolCalls).toHaveLength(1);
    asking.finish();
  }, 180_000);
});
