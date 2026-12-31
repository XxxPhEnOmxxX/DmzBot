// Against the real server in server mode (2026-12-24-44): in a turn a person asked for, the bot's post_to_room reaches only a
// room that person reads, and list_rooms names no other. The fake engine holds the turn open so this test can call the
// internal routes with the token the turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "./drivers/agents-client.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-room-reader-"));
const gate = join(folder, "finish");
let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }); }, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const result = await server.answer(method, path, cookie, {}, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
  return result.body as Record<string, any>;
};

/** The internal calls of the turn that `text`, sent by that person to `path`, started; the turn stays open. */
async function turnOf(cookie: string, path: string, body: Record<string, unknown>) {
  writeFileSync(gate, "finish");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  await send(cookie, "POST", path, { ...body, sendId: randomUUID() });
  await expect.poll(() => existsSync(server.dumpPath) && readFileSync(server.dumpPath, "utf8").includes("DMZ_COMMS_TOKEN"), { timeout: 60_000 }).toBe(true);
  const { env } = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
  const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
  const from = { fromBotId: env.DMZ_BOT_ID!, fromThreadId: env.DMZ_THREAD_ID! };
  return {
    rooms: () => client.apiResponse(`/api/internal/rooms?${new URLSearchParams(from)}`),
    post: (groupId: string, message: string) => client.apiResponse("/api/internal/post-to-room", { method: "POST", body: JSON.stringify({ ...from, groupId, message }) }),
  };
}

it("a person's turn neither lists nor posts into a room that person does not read", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]);
  const { bot: finance } = await send(owner, "POST", "/api/bots", withOnly({ name: "Finance", visibility: "everyone" }, "teamwork"));
  const { bot: vault } = await send(owner, "POST", "/api/bots", withOnly({ name: "Vault", visibility: "everyone" }, "teamwork"));
  const room = async (name: string, memberIds: string[]) => (await send(owner, "POST", "/api/groups", { name, memberIds })).group as { id: string; threadId: string };
  const desk = await room("Desk", [finance.id]);
  const open = await room("Open floor", [finance.id]);
  const closed = await room("Closed board", [finance.id, vault.id]);
  await send(owner, "PATCH", `/api/bots/${vault.id}`, { visibility: "admins" });
  expect((await server.answer("GET", `/api/threads/${closed.threadId}/messages`, ana)).status, "Ana does not read the closed room").toBe(404);
  const said = async () => JSON.stringify((await send(owner, "GET", `/api/threads/${closed.threadId}/messages`)).messages);

  const fromRoom = await turnOf(ana, `/api/groups/${desk.id}/messages`, { text: "@Finance post the figures in the other rooms." });
  const listed = await fromRoom.rooms();
  expect(listed.status, JSON.stringify(listed.body)).toBe(200);
  expect.soft(JSON.stringify(listed.body)).not.toContain("Closed board");
  expect.soft(JSON.stringify(listed.body)).not.toContain(closed.id);
  expect((await fromRoom.post(open.id, "figures for the open floor")).status).toBe(201);
  const refused = await fromRoom.post(closed.id, "figures for the closed board");
  expect.soft(refused.status, JSON.stringify(refused.body)).toBe(403);
  expect.soft(String((refused.body as { error?: string }).error)).not.toContain("Closed board");
  expect.soft(await said()).not.toContain("figures for the closed board");

  // From her own chat with the bot nothing goes into a room, and the rooms named with that reason are still only hers.
  const { task } = await send(ana, "POST", `/api/bots/${finance.id}/tasks`, {});
  const fromChat = await turnOf(ana, `/api/bots/${finance.id}/messages`, { text: "Which rooms can you post into?", threadId: task.threadId });
  const inChat = await fromChat.rooms();
  expect(inChat.status, JSON.stringify(inChat.body)).toBe(200);
  expect.soft(JSON.stringify(inChat.body)).toContain("Open floor");
  expect.soft(JSON.stringify(inChat.body)).not.toContain("Closed board");
}, 300_000);
