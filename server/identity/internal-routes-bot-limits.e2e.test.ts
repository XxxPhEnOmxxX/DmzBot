// What was turned off or left out for a bot, on the real server: the internal routes behind its tools refuse the turn's own
// bearer, which any program in the bot's box can read. The person asking is the owner, who may do everything, so nothing
// but the bot's own limit is left to refuse.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AGENTS_TOOL_ALIASES } from "../../shared/agents-tool-names.ts";
import { workflowSchema } from "../../shared/skill-burger/format.ts";
import { TOOL_GROUPS } from "../../shared/tool-groups.ts";
import { withConnections } from "../connections.ts";
import { ALWAYS_ON_TOOLS } from "../drivers/agents-tool-groups.ts";
import { saveWorkflowSkill } from "../skill-burger/store.ts";
import { withEverything, withOnly } from "../testing/bot-with-everything.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { INTERNAL_ROUTES, internalUseOf } from "./internal-route-permissions.ts";

type Turn = { url: string; token: string };
type Bot = { id: string; threadId: string };
let server: IdentityServer, owner: string, folder: string, release: string;
let bots: Record<"whole" | "noSetup" | "selected" | "bare" | "flow" | "atlas", Bot>;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-bot-limits-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release }, { features: { skillBurger: true } });
  owner = server.ownerCookie();
  bots = { whole: await newBot(), noSetup: await newBot(), selected: await newBot(), bare: await newBot(), flow: await newBot(), atlas: await newBot("Atlas") };
  // No route connects anything yet, so what each has is put on disk: everything, since every route is tried, but for one.
  await server.restart((dataDir) => {
    const file = join(dataDir, "bots.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as Array<{ id: string }>;
    for (const bot of saved) Object.assign(bot, bot.id === bots.bare.id ? withOnly({}, "teamwork") : withEverything({}));
    writeFileSync(file, JSON.stringify(saved));
    const hand = { id: "s1", label: "Ask Atlas", kind: "delegate", tasks: [{ bot: { id: bots.atlas.id, name: "Atlas" }, message: "Count the lamps." }] };
    const kept = saveWorkflowSkill({ workflow: workflowSchema.parse({ version: 1, summary: "Count", args: {}, steps: [hand] }), name: "count-lamps", botIds: [bots.flow.id], origin: bots.flow.id, root: join(dataDir, "skills-library") });
    expect(kept).not.toHaveProperty("error");
  });
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

/** The routes behind tools a capability can take away, each as a call. */
const ROUTES = INTERNAL_ROUTES.flatMap((line) => line.methods.flatMap((method) => {
  const use = internalUseOf(method, line)!;
  const cut = "tools" in use && use.tools.every((name) => (AGENTS_TOOL_ALIASES[name]?.tools ?? [name]).every((tool) => !ALWAYS_ON_TOOLS.has(tool)));
  return cut ? [{ method, path: line.path.replace(/:\w+/g, "x") }] : [];
}));

async function newBot(name = `Nova ${randomUUID().slice(0, 6)}`): Promise<Bot> {
  const { id } = (await server.answer("POST", "/api/bots", owner, {}, { name })).body.bot as { id: string };
  const opened = await server.answer("POST", `/api/bots/${id}/tasks`, owner, {}, { title: "Alone" });
  return { id, threadId: (opened.body.task as { threadId: string }).threadId };
}
async function change(id: string, limits: Record<string, unknown>): Promise<void> {
  const changed = await server.answer("PATCH", `/api/bots/${id}`, owner, {}, limits);
  expect(changed.status, JSON.stringify(changed.body)).toBe(200);
}
/** The bearer of a turn the engine holds open until `during` is done; `settled`: what has to come to rest before the next one. */
async function inTurn(bot: Bot, during: (turn: Turn) => Promise<void>, settled?: () => Promise<void>): Promise<void> {
  const text = `count ${randomUUID()}`;
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text, threadId: bot.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let turn: Turn | undefined;
  await vi.waitFor(() => {
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
    expect(JSON.stringify(dump.prompt)).toContain(text);
    const { env } = dump.mcpConfig.mcpServers.agents;
    // A bot with a selection of tools reaches the agents server through the gate, which holds that server's environment.
    const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = env.DMZ_GATE_UPSTREAM ? (JSON.parse(env.DMZ_GATE_UPSTREAM) as { env: Record<string, string> }).env : env;
    turn = { url: url!, token: token! };
  }, { timeout: 30_000, interval: 50 });
  try { await during(turn!); } finally {
    writeFileSync(release, "");
    await vi.waitFor(async () => expect((await call(turn!, "POST", "/api/internal/attach-file", {})).status).toBe(401), { timeout: 30_000, interval: 50 });
    if (settled) await vi.waitFor(settled, { timeout: 30_000, interval: 100 });
    rmSync(release);
  }
}
async function call(turn: Turn, method: string, path: string, body: unknown = {}): Promise<{ status: number; code?: unknown; errorKey?: unknown }> {
  const res = await fetch(`${turn.url}${path}`, {
    method, headers: { authorization: `Bearer ${turn.token}`, ...(method === "GET" ? {} : { "content-type": "application/json" }) },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5_000),
  }).catch((error: Error) => { if (error.name === "TimeoutError") return null; throw error; });
  // Past the refusals, some of these wait for a person or a page.
  if (!res) return { status: 0 };
  const text = await res.text();
  let said: { code?: unknown; errorKey?: unknown } = {};
  try { said = JSON.parse(text) as typeof said; } catch { /* a stream, or no body */ }
  return { status: res.status, code: said.code, errorKey: said.errorKey };
}
const REFUSED = { status: 403, code: "bot_limit", errorKey: "serverError.agents.botLimit" };

describe("the internal routes, for a bot with everything turned off", () => {
  it("refuse each call behind a tool it does not have, and serve the same call once it is on again", async () => {
    expect(ROUTES.length).toBeGreaterThan(60);
    const bot = bots.whole;
    await change(bot.id, { toolsOff: [...TOOL_GROUPS], memoryEnabled: false });
    await inTurn(bot, async (turn) => {
      for (const { method, path } of ROUTES) expect([method, path, await call(turn, method, path)]).toEqual([method, path, REFUSED]);
      expect((await call(turn, "POST", "/api/internal/attach-file")).code, "what is always on").not.toBe("bot_limit");
    });
    await change(bot.id, { toolsOff: [], memoryEnabled: true });
    await inTurn(bot, async (turn) => {
      for (const { method, path } of ROUTES) expect([method, path, (await call(turn, method, path)).code]).not.toEqual([method, path, "bot_limit"]);
    });
  }, 180_000);

  it("refuse what nobody connected to the bot, once connections take effect", async () => {
    const inEffect = withConnections<{ connections: []; toolsOff?: readonly string[] }>({ connections: [] }).toolsOff !== undefined;
    await inTurn(bots.bare, async (turn) => {
      expect((await call(turn, "GET", "/api/internal/agents")).status).toBe(200);
      expect((await call(turn, "POST", "/api/internal/mcp-servers", { action: "list" })).code).toBe(inEffect ? "bot_limit" : undefined);
    });
  }, 120_000);

  it("refuse only what was turned off, and nothing gets saved", async () => {
    await change(bots.noSetup.id, { toolsOff: ["setup"] });
    await inTurn(bots.noSetup, async (turn) => {
      expect(await call(turn, "POST", "/api/internal/mcp-servers", { action: "add", name: "docs", url: "https://docs.example/mcp" })).toEqual(REFUSED);
      expect((await call(turn, "GET", "/api/internal/agents")).status).toBe(200);
    });
    expect(JSON.stringify((await server.answer("GET", "/api/mcp/servers", owner)).body)).not.toContain("docs.example");
  }, 120_000);
});

describe("the internal routes, for a bot with a selection of tools", () => {
  it("serve the tools it selects and refuse the others", async () => {
    await change(bots.selected.id, { toolScope: { allow: ["native:*", "mcp:agents:list_bots"] } });
    await inTurn(bots.selected, async (turn) => {
      expect((await call(turn, "GET", "/api/internal/agents")).status).toBe(200);
      expect(await call(turn, "POST", "/api/internal/mcp-servers", { action: "list" })).toEqual(REFUSED);
      expect(await call(turn, "POST", "/api/internal/memory", { action: "append", text: "The lamps are green." })).toEqual(REFUSED);
    });
  }, 120_000);
});

describe("a saved flow that hands work to another bot", () => {
  const post = async (turn: Turn, path: string, body: unknown) => {
    const res = await fetch(`${turn.url}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${turn.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return JSON.stringify(await res.json());
  };

  it("finds the other bot and reads its answer though the bot itself may list neither", async () => {
    await change(bots.flow.id, { toolScope: { allow: ["native:*", "mcp:agents:run_workflow", "mcp:agents:coordinate_bots"] } });
    let id: string | undefined;
    await inTurn(bots.flow, async (turn) => {
      expect(await call(turn, "GET", "/api/internal/agents"), "the bot asking for itself").toEqual(REFUSED);
      const run = await post(turn, "skill-burgers/run", { name: "count-lamps" });
      expect(run).toContain('"type":"teammates"');
      id = (/"resume":"([^"]+)"|"run":"([^"]+)"/.exec(run) ?? []).slice(1).find(Boolean);
    }, async () => {
      // The other bot answers and the first is woken by it, which is another turn: only then is the answer to be read.
      expect(readFileSync(server.dumpPath, "utf8")).toContain("These replies are for the Skill Burger");
      const { bots: now } = (await server.answer("GET", "/api/bots", owner)).body as { bots: Array<{ id: string; busy?: boolean }> };
      expect(now.filter((bot) => bot.busy)).toEqual([]);
    });
    await inTurn(bots.flow, async (turn) => {
      expect(await post(turn, "skill-burgers/resume", { run: id, response: "back" })).toContain('"status":"ok"');
    });
  }, 120_000);

  it("says why when the bot may not hand work over at all", async () => {
    await change(bots.flow.id, { toolScope: { allow: ["native:*", "mcp:agents:run_workflow"] } });
    await inTurn(bots.flow, async (turn) => {
      expect(await post(turn, "skill-burgers/run", { name: "count-lamps" })).toContain("This bot does not have coordinate_bots");
    });
  }, 120_000);
});
