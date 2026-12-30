// A routine whose target is a room goal runs as its author, as every other run of a routine does (2026-12-23-39). Against
// the real server in server mode: the fake engine holds a turn open so this test can call the internal routes with the
// token that turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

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

/** A new room with one bot of `maker`'s, which everyone may talk to. */
async function place(maker = owner, more: Json = {}) {
  const { bot } = await send(maker, "POST", "/api/bots", withOnly({ name: `Nova ${randomUUID().slice(0, 6)}`, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "setup", "teamwork"));
  await send(owner, "PUT", `/api/bots/${bot.id}/access`, { everyone: "chat", people: {} });
  if (Object.keys(more).length) await send(owner, "PATCH", `/api/bots/${bot.id}`, more);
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
  const call = async (path: string, body: Json) => {
    const { status, body: said } = await server.answer("POST", `/api/internal/${path}`, undefined, { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}` }, body);
    return { status, said, refusedFor: said.code === "agent_permission" ? said.permission as string : null };
  };
  return Object.assign(call, { threadId: env.DMZ_THREAD_ID as string | undefined });
}

const routineOf = (cookie: string, at: Place, marker: string, target: Json, classes: string[] = []) => async () => {
  const { routine } = await send(cookie, "POST", "/api/routines", { name: marker, prompt: marker, botId: at.bot, enabled: true, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, ...target });
  if (classes.length) await send(cookie, "PUT", `/api/automations/${routine.id}/mandate`, { classes, native: "refused", outside: "refuse" });
  await send(cookie, "POST", `/api/routines/${routine.id}/run`);
};
const goalRoutine = (cookie: string, at: Place, marker: string, classes?: string[]) => routineOf(cookie, at, marker, { target: "room-goal", groupId: at.room }, classes);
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
    const call = await turn("OWNER-GOAL", goalRoutine(owner, await place(), "OWNER-GOAL", ["write"]));
    const saved = await call("memory", { action: "append", text: "The Harbor term" });
    expect(saved.status, JSON.stringify(saved.said)).toBe(200);
  }, 120_000);

  it("still saves nothing in the room's memory for an author who does not manage bots", async () => {
    const at = await place(), call = await turn("MEMBER-NOTE", goalRoutine(member, at, "MEMBER-NOTE"));
    expect((await call("memory", { action: "append", text: "The Orchard term" })).refusedFor).toBe("bots.manage");
    expect((await call("memory/log", { text: "Orchard term decided" })).refusedFor).toBe("bots.manage");
    expect(JSON.stringify((await send(owner, "GET", `/api/groups/${at.room}/memory/${at.bot}/journal`)).entries)).not.toContain("Orchard");
  }, 120_000);

  it("does no more than the bot's owner may, whatever its author may", async () => {
    const maker = server.cookieFor(["bots.create", "routines.create"]);
    const call = await turn("OWNER-LIMIT", goalRoutine(owner, await place(maker), "OWNER-LIMIT"));
    expect((await call("create-bot", {})).refusedFor, "both may").toBeNull();
    expect((await call("create-room", {})).refusedFor, "only the author may").toBe("rooms.create");
    expect((await call("memory", { action: "append", text: "The Harbor term" })).refusedFor).toBe("bots.manage");
  }, 120_000);

  it("is still anyone's to stop who may chat in the room: its author asked for nothing", async () => {
    const at = await place(), call = await turn("STOP-GOAL", goalRoutine(owner, at, "STOP-GOAL"));
    const stopped = await server.answer("POST", `/api/groups/${at.room}/interrupt`, member, {}, { threadId: call.threadId });
    expect(stopped.status, JSON.stringify(stopped.body)).toBe(200);
    expect((await call("create-room", {})).status, "the turn is over").toBe(401);
  }, 120_000);

  it("adds an MCP server on the terms the same author's routine on the bot has: at once with the mandate, at Full access and at Ask, with no card; without it, refused", async () => {
    const author = server.cookieFor(["routines.create", "connectors.manage", "bots.trust"]); // bots.trust gives the mandate
    for (const approvalMode of ["full", "ask"]) {
      const bare = await place(owner, { approvalMode }), without = await turn(`NONE-${approvalMode}`, routineOf(author, bare, `NONE-${approvalMode}`, {}, []));
      const refused = await without("mcp-servers", { action: "add", name: `none-${approvalMode}`, url: "http://127.0.0.1:9/mcp" });
      expect(refused.status, JSON.stringify(refused.said)).toBe(409);
      const said: string[] = [];
      for (const target of ["bot", "room"]) {
        const at = await place(owner, { approvalMode }), marker = `MCP-${approvalMode}-${target}`, name = marker.toLowerCase();
        const call = await turn(marker, target === "room" ? goalRoutine(author, at, marker, ["write"]) : routineOf(author, at, marker, {}, ["write"]));
        const added = await call("mcp-servers", { action: "add", name, url: "http://127.0.0.1:9/mcp" });
        expect(added.status, `${marker}: ${JSON.stringify(added.said)}`).toBe(201);
        // The other bots it names are the ones these tests made so far.
        said.push(JSON.stringify(added.said).replaceAll(name, "NAME").replace(/other bots too: .*?\. /, "other bots too. "));
        if (target !== "room") continue;
        // Each run works in a conversation of its own in the room. The mandate allowed it, so no card (Q879).
        const { messages } = await send(owner, "GET", `/api/threads/${call.threadId}/messages`);
        expect((messages as Json[]).filter((line) => line.card?.requestId), `${marker}`).toEqual([]);
      }
      expect(said[1], approvalMode).toBe(said[0]);
      expect(said[0], approvalMode).not.toContain("switched off");
    }
  }, 240_000);
});
