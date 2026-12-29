// A person's first request makes their own DmzBot, and a new bot has every automation checked. That check is the server's
// own upkeep and may write; the GET that set it off may not (2026-12-29-16). The real server, with the guard that refuses.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer, ana: string;
beforeAll(async () => {
  server = await startIdentityServer({ DMZ_GET_WRITES: "throw" });
  ana = server.cookieFor(["bots.manage", "bots.trust", "routines.create"]);
}, 180_000);
afterAll(async () => { await server?.stop(); });

const routines = async () => (await server.answer("GET", "/api/routines", ana)).body.routines as { id: string; enabled: boolean; pausedReason?: string }[];

it("pauses what lost its author's permission, and says so in the audit, when another person's first GET sets the check off", async () => {
  const bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as { id: string; defaultBot?: unknown }[]).find((one) => one.defaultBot)!;
  const made = await server.answer("POST", "/api/routines", ana, {}, { name: "Brief", prompt: "Sum up.", botId: bot.id, enabled: true, schedule: { type: "interval", everyMinutes: 600, anchorAt: Date.now() + 36_000_000 } });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  const { id } = made.body.routine as { id: string };
  // Written past the server, so nothing has checked it yet.
  server.database((db) => db.prepare("DELETE FROM profile_permissions WHERE profile_id = ? AND permission = 'routines.create'").run(server.profileOf(ana)));
  const newcomer = server.cookieFor(["bots.manage"]);
  expect((await server.answer("GET", "/api/studio", newcomer)).status).toBe(200);

  await expect.poll(async () => (await routines()).find((one) => one.id === id), { timeout: 5_000 }).toMatchObject({ enabled: false, pausedReason: "author-lacks-permission" });
  expect(server.output()).not.toContain("GET wrote");
  expect(server.output()).not.toContain("automations: could not check");
  const audited = server.database((db) => db.prepare("SELECT actor, details FROM audit WHERE event = 'agents.work-paused'").all()) as { actor: string; details: string }[];
  expect(audited.map(({ actor, details }) => ({ actor, ...JSON.parse(details) }))).toEqual([{ actor: "system", item: id, kind: "routine", reason: "author-lacks-permission" }]);
}, 60_000);
