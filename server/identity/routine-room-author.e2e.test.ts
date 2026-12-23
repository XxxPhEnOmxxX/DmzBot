// A routine whose target is a room goal runs as its author, as every other run of a routine does (2026-12-23-39). Against
// the real server in server mode: the fake engine holds a turn open so this test can call the internal routes with the
// token that turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Json = Record<string, any>;
let server: IdentityServer;
let owner: string, member: string;
beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  member = server.cookieFor(["routines.create", "rooms.create", "bots.create"]);
}, 150_000);
afterAll(async () => { await server?.stop(); });

const send = async (cookie: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const result = await server.answer(method, path, cookie, {}, body);
  expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
  return result.body;
};

/** A new room with one bot of the owner's, which everyone may talk to. */
async function place() {
  const { bot } = await send(owner, "POST", "/api/bots", { name: `Nova ${randomUUID().slice(0, 6)}`, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  const { group } = await send(owner, "POST", "/api/groups", { name: "Office", memberIds: [bot.id] });
  return { bot: bot.id as string, room: group.id as string, threadId: group.threadId as string };
}
type Place = Awaited<ReturnType<typeof place>>;

/** What the turn that `begin` starts may call, answered as `null` or the permission it was refused for. */
async function turn(marker: string, begin: () => Promise<unknown>) {
  rmSync(server.dumpPath, { force: true });
  await begin();
  const raw = () => (existsSync(server.dumpPath) ? readFileSync(server.dumpPath, "utf8") : "");
  await expect.poll(() => raw().includes(marker) && raw().includes("DMZ_COMMS_TOKEN"), { timeout: 60_000 }).toBe(true);
  const { env } = (JSON.parse(raw()) as Json).mcpConfig.mcpServers.agents;
  return async (path: string, body: Json) => {
    const { status, body: said } = await server.answer("POST", `/api/internal/${path}`, undefined, { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}` }, body);
    return { status, said, refusedFor: said.code === "agent_permission" ? said.permission as string : null };
  };
}

const routineOf = (cookie: string, at: Place, marker: string, target: Json) => async () => {
  const { routine } = await send(cookie, "POST", "/api/routines", { name: marker, prompt: marker, botId: at.bot, enabled: true, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, ...target });
  await send(cookie, "POST", `/api/routines/${routine.id}/run`);
};
const goalRoutine = (cookie: string, at: Place, marker: string) => routineOf(cookie, at, marker, { target: "room-goal", groupId: at.room });
const goalAsked = (cookie: string, at: Place, marker: string) => () => send(cookie, "POST", `/api/groups/${at.room}/messages`, { text: marker, mode: "goal", threadId: at.threadId, sendId: randomUUID() });

describe("a routine with a room goal", () => {
  it("control: the same goal asked by the owner in the room, and the owner's routine on the bot, act for the owner", async () => {
    const asked = await turn("ASKED-GOAL", goalAsked(owner, await place(), "ASKED-GOAL"));
    expect((await asked("create-room", {})).refusedFor).toBeNull();
    expect((await asked("memory", { action: "append", text: "The Harbor term" })).status).toBe(200);
    const direct = await turn("BOT-ROUTINE", routineOf(owner, await place(), "BOT-ROUTINE", {}));
    expect((await direct("create-room", {})).refusedFor).toBeNull();
  }, 180_000);

  it("acts for its author, who may make rooms", async () => {
    const call = await turn("MEMBER-GOAL", goalRoutine(member, await place(), "MEMBER-GOAL"));
    expect((await call("create-room", {})).refusedFor).toBeNull();
  }, 120_000);

  it("saves in the room's memory when its author manages bots", async () => {
    const call = await turn("OWNER-GOAL", goalRoutine(owner, await place(), "OWNER-GOAL"));
    const saved = await call("memory", { action: "append", text: "The Harbor term" });
    expect(saved.status, JSON.stringify(saved.said)).toBe(200);
  }, 120_000);
});
