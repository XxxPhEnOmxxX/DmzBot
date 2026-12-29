// Team memory of a group (2026-12-13-11 F6b): the group's own bots read it and write to it, and no bot of the group above,
// below or beside does. Moving a bot changes what it reads.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Json = Record<string, any>;
const folder = mkdtempSync(join(tmpdir(), "dmz-group-memory-"));
const dump = join(folder, "spawn.json");
let server: IdentityServer;
let owner: string, gina: string;
let south: string, desk: string, north: string;
const bots: Record<"above" | "own" | "beside" | "loose", Json> = {} as never;

const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body ?? {});
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const remember = (unit: string, name: string) => ok(owner, "POST", `/api/team-memory?unit=${unit}`, { kind: "term", name, detail: `${name} detail` });
/** What a new turn of this bot was started with, and the call back the turn holds. */
async function turn(bot: Json, room?: Json) {
  const threadId = room ? (room.threadId as string) : ((await ok(owner, "POST", `/api/bots/${bot.id}/tasks`)).task as Json).threadId as string;
  const marker = `TURN-${randomUUID()}`;
  rmSync(dump, { force: true });
  await ok(owner, "POST", room ? `/api/groups/${room.id}/messages` : `/api/bots/${bot.id}/messages`, { text: marker, threadId, sendId: randomUUID() });
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const token = (JSON.parse(raw) as Json).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
  return {
    started: raw,
    threadId,
    remember: (name: string) => server.answer("POST", "/api/internal/team-memory", undefined, { authorization: `Bearer ${token}` },
      { fromBotId: bot.id, fromThreadId: threadId, kind: "term", name, detail: `${name} detail` }),
    stop: () => call(owner, "POST", room ? `/api/groups/${room.id}/interrupt` : `/api/bots/${bot.id}/interrupt`, { threadId }),
  };
}
const reads = async (bot: Json) => {
  const seen = await turn(bot);
  await seen.stop();
  return ["SOUTHFACT", "DESKFACT", "NORTHFACT"].filter((word) => seen.started.includes(word));
};

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  const unit = async (name: string, parentId?: string) => ((await ok(owner, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit as Json).id as string;
  south = await unit("Sul");
  desk = await unit("Balcão", south);
  north = await unit("Norte");
  const me = (await ok(gina, "GET", "/api/identity/me")).person as { id: string };
  for (const id of [south, desk, north]) await ok(owner, "PUT", `/api/org/units/${id}/people/${me.id}`, { role: "responsible" });
  for (const [key, unitId] of [["above", south], ["own", desk], ["beside", north], ["loose", null]] as const) {
    bots[key] = (await ok(owner, "POST", "/api/bots", withOnly({ name: `Bot ${key}`, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "setup"))).bot as Json;
    if (unitId) await ok(owner, "PUT", `/api/bots/${bots[key].id}/unit`, { unitId });
    await ok(owner, "PUT", `/api/bots/${bots[key].id}/access`, { everyone: "chat", people: {} });
  }
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("team memory of a group", () => {
  it("is for who already manages team memory", async () => {
    expect((await call(gina, "GET", `/api/team-memory?unit=${desk}`)).status).toBe(403);
    expect((await call(owner, "GET", "/api/team-memory?unit=nope")).status).toBe(404);
  }, 30_000);

  it("is read by the group's own bots alone, both ways up and down the tree", async () => {
    await remember(south, "SOUTHFACT");
    await remember(desk, "DESKFACT");
    await remember(north, "NORTHFACT");
    expect(await reads(bots.above)).toEqual(["SOUTHFACT"]);
    expect(await reads(bots.own)).toEqual(["DESKFACT"]);
    expect(await reads(bots.beside)).toEqual(["NORTHFACT"]);
    expect(await reads(bots.loose)).toEqual([]);
    expect(((await ok(owner, "GET", "/api/team-memory?section=")).entries as Json[])).toEqual([]);
  }, 120_000);

  it("takes what a bot proposes into its own group, with undo", async () => {
    // A room of the group's bot is nobody's private conversation, which is what shared memory may be written from.
    const room = (await ok(owner, "POST", "/api/groups", { name: "Balcão sala", memberIds: [bots.own.id] })).group as Json;
    const seen = await turn(bots.own, room);
    const proposed = await seen.remember("TOOLFACT");
    expect(proposed.status, JSON.stringify(proposed.body)).toBe(201);
    await seen.stop();
    const names = async (unit: string) => ((await ok(owner, "GET", `/api/team-memory?unit=${unit}`)).entries as Json[]).map((entry) => entry.name);
    expect(await names(desk)).toContain("TOOLFACT");
    expect(await names(south)).not.toContain("TOOLFACT");
    const answered = await call(owner, "POST", `/api/threads/${seen.threadId}/card`, { requestId: proposed.body.requestId, behavior: "allow" });
    expect(answered.status).toBeLessThan(500);
  }, 60_000);

  it("changes with the group the bot is moved to", async () => {
    await ok(owner, "PUT", `/api/bots/${bots.beside.id}/unit`, { unitId: south });
    expect(await reads(bots.beside)).toEqual(["SOUTHFACT"]);
  }, 60_000);
});
