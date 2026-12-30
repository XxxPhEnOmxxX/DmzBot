// What a bot's turn gets back from its internal routes on a server (2026-12-14-26): the gate's filter of what a person
// sees is not the turn's, and what filters the turn is its permissions (host/internal-turn-gate.ts).
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-turn-auth-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  [owner, ana] = [server.ownerCookie(), server.cookieFor([])];
}, 120_000);
afterAll(async () => {
  if (release) writeFileSync(release, "");
  await server?.stop();
  await removeTempDir(folder);
});

it("answers a turn's internal calls unnarrowed, and refuses what its asker may not do", async () => {
  const make = async (name: string) => {
    const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "teamwork", "setup"))).body.bot as { id: string; threadId: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    return bot;
  };
  const nova = await make("Nova");
  await make("Pia");
  const opened = await server.answer("POST", `/api/bots/${nova.id}/tasks`, ana, {}, {});
  expect(opened.status, JSON.stringify(opened.body)).toBeLessThan(300);
  const chat = (opened.body.task as { threadId: string }).threadId;

  expect((await server.answer("POST", `/api/bots/${nova.id}/messages`, ana, {}, { text: "count the chairs", threadId: chat, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await expect.poll(() => {
    try { dump = JSON.parse(readFileSync(server.dumpPath, "utf8")); } catch { return false; }
    return JSON.stringify(dump!.prompt).includes("count the chairs");
  }, { timeout: 30_000 }).toBe(true);
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  const headers = { authorization: `Bearer ${token}` };

  // It reads its own conversation, Ana's private one, which a person who is nobody would be told does not exist.
  const lines = (await server.answer("GET", `/api/threads/${chat}/messages`, ana)).body.messages as Array<{ id: string; role: string }>;
  const asked = lines.find((line) => line.role === "user")!;
  const read = await fetch(`${url}/api/internal/session-read?fromBotId=${nova.id}&threadId=${chat}&messageId=${asked.id}`, { headers });
  const message = await read.json() as { text?: string };
  expect([read.status, message.text], JSON.stringify(message)).toEqual([200, "count the chairs"]);
  const listed = await fetch(`${url}/api/internal/agents?self=${nova.id}&fromThreadId=${chat}`, { headers });
  const body = await listed.json() as { bots: Array<Record<string, unknown> & { name: string }> };
  expect(listed.status, JSON.stringify(body)).toBe(200);
  const pia = body.bots.find((bot) => bot.name === "Pia");
  expect(pia, JSON.stringify(body)).toBeDefined();
  expect(pia).not.toHaveProperty("yourAccess");

  const created = await fetch(`${url}/api/internal/create-bot`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ name: "Extra" }) });
  expect([created.status, ((await created.json()) as { code?: string }).code]).toEqual([403, "agent_permission"]);
}, 60_000);
