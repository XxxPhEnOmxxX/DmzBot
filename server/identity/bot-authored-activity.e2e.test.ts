// The admin activity log with a bot as the author, on the real server (2026-12-27-82): what it changes by itself in its
// memory and skills is its line, for whoever asked; what a person confirmed on a card, or changed by asking, stays theirs.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Entry = { type: string; who: string; what: string; action?: string; tool?: string; target?: { name?: string }; author?: { tool: string; layer?: string; count: number; for?: unknown } };
type Launch = { url: string; token: string; data: string; threadId: string };
const folder = mkdtempSync(join(tmpdir(), "dmz-bot-activity-")), release = join(folder, "release");
let server: IdentityServer;
let owner: string, auditor: string;
let bot: { id: string };

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  auditor = server.cookieFor(["audit.view"]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "computer", "data", "setup", "skill-authoring"))).body.bot as { id: string };
  expect((await server.answer("PUT", "/api/config", owner, {}, { features: { skillAuthoring: true } })).status).toBe(200);
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function turn(): Promise<Launch> {
  const { threadId } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, owner, {}, { title: "Alone" })).body.task as { threadId: string };
  expect((await server.answer("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, owner, {}, { approvalMode: "full" })).status).toBe(200);
  const text = `Go on ${randomUUID()}`;
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text, threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let env: Record<string, string> = {}, data = "";
  await vi.waitFor(() => {
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump.prompt)).toContain(text);
    env = dump.mcpConfig.mcpServers.agents.env;
    data = dump.mcpConfig.mcpServers.data.env[harnessMcpTokenEnv("data")];
  }, { timeout: 30_000, interval: 50 });
  return { url: env.DMZ_HARNESS_URL!, token: env.DMZ_COMMS_TOKEN!, data, threadId };
}
const call = async (at: Launch, path: string, body: Record<string, unknown>, token = at.token) => {
  const res = await fetch(`${at.url}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() as Record<string, any> };
};
const settle = async (at: Launch) => {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await call(at, "app-settings", { action: "places" })).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
};
const read = async () => (await server.answer("GET", "/api/admin-activity?what=all", auditor)).body.entries as Entry[];
const byBot = async () => (await read()).filter((entry) => entry.author);
const skill = (name: string) => ({ action: "create", source: "conversation", skill_md: `---\nname: ${name}\ndescription: Counts the lanterns\n---\n\n# Count\n\nCount every Lantern twice.\n` });
const csv = () => new Promise<string>((resolve, reject) => {
  const headers = { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", cookie: auditor };
  const req = request(`http://127.0.0.1:${server.port()}/api/admin-activity.csv?what=bot`, { headers }, (res) => {
    let text = "";
    res.on("data", (chunk) => (text += chunk)).on("end", () => resolve(text));
  });
  req.on("error", reject).end();
});

it("lists what the bot changed by itself, for whoever asked, one line for each tool of a turn", async () => {
  const at = await turn();
  for (let index = 0; index < 10; index++) expect((await call(at, "memory", { action: "append", text: `Lantern ${index} is green`, scope: "everywhere" })).status).toBe(200);
  expect((await call(at, "memory/log", { text: "Counted the Lantern" })).status).toBe(200);
  const made = await call(at, "skills/stage", skill("count-lanterns"));
  expect([made.status, made.body.state], JSON.stringify(made.body)).toEqual([201, "applied"]);
  await settle(at);

  const rows = await byBot();
  expect(rows.map((row) => [row.author!.tool, row.action, row.author!.layer ?? row.target?.name, row.author!.count]).sort()).toEqual([
    ["memory_log", "memory.update", "person", 1], ["memory_update", "memory.update", "person", 10], ["skill_manage", "skill.update", "count-lanterns", 1],
  ]);
  for (const row of rows) expect([row.who, row.what, row.author!.for]).toEqual(["Nova", "bot", { person: expect.any(String) }]);
  const exported = await csv();
  expect(exported).toMatch(/Nova \(bot\) for [^,]+,bot,memory\.update,person memory,,,,Nova,memory_update,10 changes,/);
  for (const text of [JSON.stringify(rows), exported]) for (const hidden of ["Lantern", "MEMORY", at.threadId]) expect(text).not.toContain(hidden);
}, 120_000);

it("leaves a skill confirmed on a card, and a setting changed by asking, to the person", async () => {
  const before = (await byBot()).length;
  const at = await turn();
  // What the turn read makes its next skill wait on a card (risk-gate.ts).
  const looked = await call(at, "data/mcp", { method: "tools/call", params: { name: "data_sql", arguments: { sql: "SELECT 1 AS one" } } }, at.data);
  expect(looked.status, JSON.stringify(looked.body)).toBe(200);
  const staged = await call(at, "skills/stage", skill("count-boats"));
  expect([staged.status, staged.body.state], JSON.stringify(staged.body)).toEqual([201, "pending"]);
  const { messages } = (await server.answer("GET", `/api/threads/${at.threadId}/messages`, owner)).body as { messages: { card?: { requestId: string; skillRequest?: { sha256: string } } }[] };
  const card = messages.find((line) => line.card?.skillRequest)!.card!;
  const answered = await server.answer("POST", `/api/bots/${bot.id}/respond`, owner, {}, { threadId: at.threadId, requestId: card.requestId, behavior: "allow", reviewedSha256: card.skillRequest!.sha256 });
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  await settle(at);
  // The yes wakes the bot to go on, and that turn writes the same dump: it has to be there before the next one.
  await vi.waitFor(() => expect(readFileSync(server.dumpPath, "utf8")).toContain("was approved and applied"), { timeout: 30_000, interval: 50 });

  const full = await turn();
  const set = await call(full, "app-settings", { action: "set", id: "bots.skillReview", value: { enabled: false } });
  expect(set.status, JSON.stringify(set.body)).toBe(200);
  await settle(full);

  const rows = await read();
  expect((await byBot()).length).toBe(before);
  expect(rows.filter((row) => row.type === "approval" && row.what === "user-approved" && row.tool === "stage_skill")).toMatchObject([{ who: expect.stringMatching(/./) }]);
  expect(rows.filter((row) => row.action === "config.update" && JSON.stringify(row).includes("skillReview"))).toHaveLength(1);
}, 120_000);
