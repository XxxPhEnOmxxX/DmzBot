// Against the real server in server mode (2026-12-24-45): in a turn a person asked for, list_room_targets names no room
// that person does not read, and neither coordinate_bots nor manage_room writes into one. The fake engine holds the turn
// open so this test can call the internal routes with the token the turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "./drivers/agents-client.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-room-coordination-"));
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
async function turnOf(cookie: string, path: string, text: string) {
  writeFileSync(gate, "finish");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  await send(cookie, "POST", path, { text, sendId: randomUUID() });
  await expect.poll(() => existsSync(server.dumpPath) && readFileSync(server.dumpPath, "utf8").includes("DMZ_COMMS_TOKEN"), { timeout: 60_000 }).toBe(true);
  const { env } = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
  const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
  const from = { fromBotId: env.DMZ_BOT_ID!, fromThreadId: env.DMZ_THREAD_ID! };
  return {
    targets: () => client.apiResponse("/api/internal/room-targets"),
    call: (route: string, body: Record<string, unknown>) => client.apiResponse(`/api/internal/${route}`, { method: "POST", body: JSON.stringify({ ...from, ...body }) }),
  };
}

it("a person's turn neither sees nor writes into a room that person does not read, by coordination or room management", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor(["rooms.create"]);
  const make = async (name: string) => (await send(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone" }, "teamwork"))).bot as { id: string };
  const chief = await make("Finance"), clerk = await make("Clerk"), vault = await make("Vault");
  // Managing rooms from a turn takes a group's coordinator.
  const unit = (await send(owner, "POST", "/api/org/units", { name: "Finance", label: "Team", parentId: null, defaultLevel: "chat" })).unit.id as string;
  await send(owner, "PUT", `/api/org/units/${unit}/people/${(await send(owner, "GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  for (const bot of [chief, clerk, vault]) await send(owner, "PUT", `/api/bots/${bot.id}/unit`, { unitId: unit });
  await send(owner, "PUT", `/api/org/units/${unit}/coordinator`, { botId: chief.id });
  const room = async (name: string, memberIds: string[]) => (await send(owner, "POST", "/api/groups", { name, memberIds })).group as { id: string; threadId: string };
  const desk = await room("Desk", [chief.id]);
  const open = await room("Open floor", [chief.id, clerk.id]);
  // The room keeps its narrower readers after the restricted bot leaves it.
  const closed = await room("Closed board", [chief.id, clerk.id, vault.id]);
  await send(owner, "PATCH", `/api/bots/${vault.id}`, { visibility: "admins" });
  await send(owner, "PATCH", `/api/groups/${closed.id}`, { memberIds: [chief.id, clerk.id] });
  expect((await server.answer("GET", `/api/threads/${closed.threadId}/messages`, ana)).status, "Ana does not read the closed room").toBe(404);
  const closedNow = async () => {
    const group = ((await send(owner, "GET", "/api/bots")).groups as Array<Record<string, any>>).find((one) => one.id === closed.id)!;
    const messages = (await send(owner, "GET", `/api/threads/${closed.threadId}/messages`)).messages;
    return JSON.stringify({ name: group.name, bulletin: group.bulletin, threadId: group.threadId, messages });
  };
  const before = await closedNow();

  const turn = await turnOf(ana, `/api/groups/${desk.id}/messages`, "@Finance ask Clerk in the other rooms.");
  const listed = await turn.targets();
  expect(listed.status, JSON.stringify(listed.body)).toBe(200);
  expect.soft(JSON.stringify(listed.body)).toContain("Open floor");
  expect.soft(JSON.stringify(listed.body)).not.toContain("Closed board");
  expect.soft(JSON.stringify(listed.body)).not.toContain(closed.id);

  const refused = async (route: string, body: Record<string, unknown>) => {
    const answer = await turn.call(route, body);
    expect.soft(answer.status, `${route} ${JSON.stringify(body)}: ${JSON.stringify(answer.body)}`).toBe(403);
    expect.soft(JSON.stringify(answer.body)).not.toContain("Closed board");
  };
  await refused("coordinate-bots", { groupId: closed.id, botIds: [clerk.id], message: "figures for the closed board" });
  await refused("manage-room", { roomId: closed.id, action: "set_bulletin", bulletin: "figures for the closed board" });
  await refused("manage-room", { roomId: closed.id, action: "rename", name: "Renamed" });
  await refused("manage-room", { roomId: closed.id, action: "new_thread", name: "Figures" });
  expect.soft(await closedNow()).toBe(before);

  const managed = await turn.call("manage-room", { roomId: open.id, action: "set_bulletin", bulletin: "weekly figures" });
  expect(managed.status, JSON.stringify(managed.body)).toBeLessThan(300);
  const sent = await turn.call("coordinate-bots", { groupId: open.id, botIds: [clerk.id], message: "figures for the open floor" });
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
}, 300_000);
