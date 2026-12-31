// Against the real server in server mode (2026-12-17-28): a member who reads a room has the bot save into that room's memory
// without managing bots, the history says who asked, and every other memory stays with who manages bots. The fake engine
// holds a turn open so this test can call the internal routes with the token the turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "./drivers/agents-client.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-room-member-"));
const gate = join(folder, "finish");
let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }); }, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const result = await server.answer(method, path, cookie, {}, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
  return result.body as Record<string, any>;
};

/** The token of the turn that `text`, said by that person in that room, started; the turn stays open. */
async function turnOf(cookie: string, groupId: string, text: string) {
  writeFileSync(gate, "finish");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  await send(cookie, "POST", `/api/groups/${groupId}/messages`, { text, sendId: randomUUID() });
  await expect.poll(() => existsSync(server.dumpPath) && readFileSync(server.dumpPath, "utf8").includes("DMZ_COMMS_TOKEN"), { timeout: 60_000 }).toBe(true);
  const { env } = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
  const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
  return (path: string, body: unknown) => client.apiResponse(`/api/internal/${path}`, { method: "POST", body: JSON.stringify(body) });
}

it("saves a member's request in that room's memory only, under their name", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone", connections: ["setup"] });
  const { group: office } = await send(owner, "POST", "/api/groups", { name: "Office", memberIds: [bot.id] });
  const { group: other } = await send(owner, "POST", "/api/groups", { name: "Other", memberIds: [bot.id] });
  const room = (id: string) => `/api/groups/${id}/memory/${bot.id}`;
  const rows = async (cookie: string, id = office.id) => (await send(cookie, "GET", `${room(id)}/journal`)).entries as { id: string; diff: string; by?: string }[];
  const names = async (cookie: string) => (await send(cookie, "GET", "/api/me")).name as string;

  const call = await turnOf(ana, office.id, "@Finance remember the Harbor term.");
  const saved = await call("memory", { action: "append", text: "The room agreed on the Harbor term" });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect((await call("memory/log", { text: "Harbor term decided" })).status).toBe(200);
  // A member forgets nothing there, and is told what can be done; the team's memory still takes who manages bots.
  const forget = await call("memory", { action: "forget", oldText: "Harbor" });
  expect([forget.status, String(forget.body.error)]).toEqual([400, expect.stringContaining("someone who manages bots")]);
  const forTeam = await call("team-memory", { action: "add", text: "Harbor for everyone" });
  expect([forTeam.status, String(forTeam.body.error)]).toEqual([403, expect.stringContaining("needs the permission bots.manage")]);

  await expect.poll(async () => JSON.stringify(await rows(bia)), { timeout: 60_000 }).toContain("Harbor");
  const asker = await names(ana);
  expect(asker).toBeTruthy();
  const harbor = (await rows(bia)).filter((one) => one.diff.includes("Harbor"));
  expect(harbor.map((row) => row.by), JSON.stringify(harbor)).toEqual(harbor.map(() => asker));
  // Reading the room is not undoing: that stays with who manages bots.
  const [row] = await rows(bia);
  expect((await server.answer("POST", `${room(office.id)}/journal/${row!.id}/revert`, ana, {}, {})).status).toBe(403);
  // Nothing of it reached another room's memory, the bot's common folder or anyone's own.
  expect(JSON.stringify(await rows(ana, other.id))).not.toContain("Harbor");
  expect((await send(owner, "GET", `/api/bots/${bot.id}/memory/file?path=MEMORY.md`)).text ?? "").not.toContain("Harbor");
  expect(JSON.stringify((await send(ana, "GET", `/api/bots/${bot.id}/memory/mine/journal`)).entries)).not.toContain("Harbor");

  // The same turn, once its asker no longer reads the room.
  await send(owner, "PATCH", `/api/bots/${bot.id}`, { visibility: "admins" });
  const late = await call("memory", { action: "append", text: "The Orchard date moved" });
  expect([401, 403]).toContain(late.status);
  expect((await server.answer("POST", `/api/groups/${office.id}/messages`, bia, {}, { text: "@Finance remember Orchard.", sendId: randomUUID() })).status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(await rows(owner))).not.toContain("Orchard");
}, 300_000);
