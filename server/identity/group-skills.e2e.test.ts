// A library skill given to a group (2026-12-13-11 F6b): the group's own bots have it, and no bot of the group above, below
// or beside. Who gives it is who already gives it to a department.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Json = Record<string, any>;
let server: IdentityServer;
let owner: string, gina: string;
let south: string, desk: string, north: string;
const bots: Record<"above" | "own" | "beside", Json> = {} as never;

const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body ?? {});
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const has = async (bot: Json) => ((await ok(owner, "GET", `/api/bots/${bot.id}/skills`)).skills as Json[]).find((skill) => skill.name === "till-closing");
const listed = async () => ((await ok(owner, "GET", "/api/skills-library")).skills as Json[]).find((skill) => skill.name === "till-closing")!;
const give = (who: string, groups: string[]) => call(who, "PATCH", "/api/skills-library/till-closing", { groups });

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  await ok(owner, "PATCH", "/api/config", { features: { skillsLibrary: true } });
  await ok(owner, "POST", "/api/skills-library", { text: "---\nname: till-closing\ndescription: How to close the till.\n---\nCount it twice.\n" });
  await ok(owner, "PATCH", "/api/skills-library/till-closing", { enabled: true });
  const unit = async (name: string, parentId?: string) => ((await ok(owner, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit as Json).id as string;
  south = await unit("Sul");
  desk = await unit("Balcão", south);
  north = await unit("Norte");
  const me = (await ok(gina, "GET", "/api/identity/me")).person as { id: string };
  for (const id of [south, desk, north]) await ok(owner, "PUT", `/api/org/units/${id}/people/${me.id}`, { role: "responsible" });
  for (const [key, unitId] of [["above", south], ["own", desk], ["beside", north]] as const) {
    bots[key] = (await ok(owner, "POST", "/api/bots", { name: `Bot ${key}` })).bot as Json;
    await ok(owner, "PUT", `/api/bots/${bots[key].id}/unit`, { unitId });
  }
}, 180_000);
afterAll(async () => { await server?.stop(); });

describe("a skill given to a group", () => {
  it("is for who already manages the library", async () => {
    expect((await give(gina, [desk])).status).toBe(403);
    expect((await give(owner, ["nope"])).status).toBe(422);
  }, 30_000);

  it("reaches the group's own bots, and no bot above, below or beside", async () => {
    expect((await give(owner, [desk])).status).toBe(200);
    expect((await listed()).groups).toEqual([desk]);
    expect(await has(bots.own)).toMatchObject({ via: "group" });
    expect(await has(bots.above)).toBeUndefined();
    expect(await has(bots.beside)).toBeUndefined();

    expect((await give(owner, [south])).status).toBe(200);
    expect(await has(bots.above)).toMatchObject({ via: "group" });
    expect(await has(bots.own)).toBeUndefined();
  }, 30_000);

  it("is not turned on again by who saw it before one more group had it", async () => {
    const row = await listed(), { stamp } = await ok(owner, "GET", "/api/skills-library/till-closing");
    const seen = { stamp, everyBot: row.everyBot, groups: row.groups, bots: (row.assignedBots as Json[]).map((bot) => bot.id) };
    await ok(owner, "PATCH", "/api/skills-library/till-closing", { enabled: false });
    // It has no bot yet; the ones that join it later would get the skill.
    const empty = ((await ok(owner, "POST", "/api/org/units", { name: "Leste" })).unit as Json).id as string;
    await give(owner, [south, empty]);
    const refused = await call(owner, "PATCH", "/api/skills-library/till-closing", { enabled: true, seen });
    expect(refused).toMatchObject({ status: 409, body: { errorKey: "serverError.skill.changedSince" } });
    expect((await listed()).enabled).toBe(false);
    await give(owner, [south]);
    await ok(owner, "PATCH", "/api/skills-library/till-closing", { enabled: true, seen });
  }, 30_000);

  it("is gained by a bot that joins the group and lost by one that leaves", async () => {
    await ok(owner, "PUT", `/api/bots/${bots.beside.id}/unit`, { unitId: south });
    expect(await has(bots.beside)).toMatchObject({ via: "group" });
    await ok(owner, "PUT", `/api/bots/${bots.above.id}/unit`, { unitId: null });
    expect(await has(bots.above)).toBeUndefined();
  }, 30_000);
});
