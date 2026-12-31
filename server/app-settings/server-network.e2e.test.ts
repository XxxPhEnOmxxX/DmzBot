// The agents' internet access asked through a bot on a real server (2026-12-14-28): the person's own private conversation
// with agents.network and no server.manage, saved by the screen's own function, as them, in the Audit log.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string };
type Answer = { status: number; body: Record<string, unknown> };

let server: IdentityServer;
let folder: string, release: string;
let owner: string, keeper: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-server-network-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  keeper = server.cookieFor(["agents.network"]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function privately(cookie: string, text: string): Promise<Launch> {
  const { threadId } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title: "Alone" })).body.task as { threadId: string };
  threads.set(cookie, threadId);
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token! };
}

const threads = new Map<string, string>();
const tasksOf = (cookie: string) => threads.get(cookie)!;

async function tool(launch: Launch, body: Record<string, unknown>): Promise<Answer> {
  const res = await fetch(`${launch.url}/api/internal/app-settings`, { method: "POST", headers: { authorization: `Bearer ${launch.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await tool(launch, { action: "places" })).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}

const audit = async () => ((await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events ?? []) as { event: string; actor?: unknown; details: Record<string, unknown> }[];

describe("the agents' internet access asked through a bot", () => {
  it("changes the policy and a bot's list as the person who asked, and says what was reached", async () => {
    const launch = await privately(keeper, "narrow the internet, said the keeper");
    try {
      const mode = await tool(launch, { action: "set", id: "agents.network.mode", value: "allowlist" });
      expect(mode.status, JSON.stringify(mode.body)).toBe(200);
      const added = await tool(launch, { action: "set", id: "agents.network.destinations", value: { add: ["api.example.com"] } });
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      const list = await tool(launch, { action: "set", id: "bots.network", value: { botId: bot.id, add: ["api.example.com"] } });
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect((await tool(launch, { action: "get", id: "agents.network.reached" })).status).toBe(200);
      expect((await server.answer("GET", "/api/agent-network", keeper)).body).toEqual({ mode: "allowlist", destinations: ["api.example.com"] });
      expect((await server.answer("GET", `/api/bots/${bot.id}/network`, keeper)).body).toEqual({ networkAllow: ["api.example.com"] });
      const lines = (await audit()).filter((line) => line.event === "agents.network-changed");
      expect(lines.map((line) => line.details.scope).sort()).toEqual(["bot", "server", "server"]);
      expect(JSON.stringify(lines)).not.toContain('"system"');
    } finally { await settle(launch); }
  }, 90_000);

  it("shows the released-addresses control to them alone, the address kept off the conversation", async () => {
    const launch = await privately(keeper, "let the load reach the warehouse, said the keeper");
    try {
      const shown = await tool(launch, { action: "show_card", card: "released-addresses", value: "postgres://warehouse.internal" });
      expect(shown.status, JSON.stringify(shown.body)).toBe(200);
      const address = "postgres://warehouse.internal:5432";
      const mine = (await server.answer("GET", "/api/agent-addresses", keeper)).body as { suggested?: Record<string, string> };
      expect(Object.values(mine.suggested ?? {})).toEqual([address]);
      expect((await server.answer("GET", "/api/agent-addresses", owner)).body).not.toHaveProperty("suggested");
      const rows = await server.answer("GET", `/api/threads/${tasksOf(keeper)}/messages`, keeper);
      expect(JSON.stringify(rows.body)).toContain("released-addresses");
      expect(JSON.stringify(rows.body)).not.toContain("warehouse.internal");
    } finally { await settle(launch); }
  }, 90_000);
});

