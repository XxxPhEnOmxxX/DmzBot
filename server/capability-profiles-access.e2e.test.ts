// Against the real server in server mode: who ties a bot to a profile, who adjusts one, and what the bot's owner may do.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 120_000);
afterAll(async () => { await server?.stop(); });

it("is for who manages bots, and so are the exceptions to one they put on a bot, which show as such", async () => {
  const ana = server.cookieFor(["bots.create"]), manager = server.cookieFor(["bots.manage"]);
  const own = await server.answer("POST", "/api/bots", ana, {}, { name: "Hers" }), path = `/api/bots/${(own.body.bot as { id: string }).id}`;
  const status = async (method: string, at: string, cookie: string, body?: unknown) => (await server.answer(method, at, cookie, {}, body)).status;
  expect(await status("PATCH", path, ana, { capabilityProfile: "support" })).toBe(403);
  expect(await status("GET", "/api/capability-profiles", ana)).toBe(403);
  expect(await status("PATCH", "/api/capability-profiles/support", ana, { off: [] })).toBe(403);

  const listed = await server.answer("GET", "/api/capability-profiles", manager);
  expect(listed.status).toBe(200);
  expect((listed.body.profiles as { id: string }[]).map(({ id }) => id), "measured or not").toEqual(["support", "analyst", "chief"]);
  expect(await status("PATCH", path, manager, { capabilityProfile: "support" })).toBe(200);
  const lines = async () => Object.fromEntries(((await server.answer("GET", `${path}/capabilities`, ana)).body.capabilities as { id: string; on: boolean; offBy?: string; exception?: true }[]).map(({ id, on, offBy, exception }) => [id, { on, offBy, exception }]));
  expect(await lines()).toMatchObject({ setup: { on: false, offBy: "profile" }, teamwork: { on: true } });
  // The profile is a limit of who manages the bot: its owner does not open past it (A18).
  expect(await status("PATCH", path, ana, { toolsOn: ["setup"] })).toBe(403);
  expect((await lines()).setup).toMatchObject({ on: false, offBy: "profile" });
  expect(await status("PATCH", path, manager, { toolsOn: ["setup"] })).toBe(200);
  expect((await lines()).setup).toEqual({ on: true, exception: true });
  const support = async () => ((await server.answer("GET", "/api/capability-profiles", manager)).body.profiles as { id: string; bots: unknown[] }[])[0]!.bots;
  expect(await support(), "whoever manages bots sees the exception").toEqual([expect.objectContaining({ name: "Hers", keeps: ["setup"] })]);

  expect(await status("PATCH", "/api/capability-profiles/support", manager, { off: ["voice"] })).toBe(200);
  const { entries } = (await server.answer("GET", "/api/admin-activity?what=bot", server.ownerCookie())).body as { entries: unknown[] };
  for (const row of [
    { action: "capability-profile.update", after: { off: ["voice"] } },
    { action: "bot.update", changed: expect.arrayContaining(["capabilityProfile"]), after: expect.objectContaining({ capabilityProfile: "support" }) },
    { action: "bot.update", changed: expect.arrayContaining(["toolsOn"]), after: expect.objectContaining({ toolsOn: ["setup"] }) },
  ]) expect(entries).toContainEqual(expect.objectContaining(row));
  expect(await status("PATCH", path, ana, { toolsOn: ["setup"], capabilityProfile: null })).toBe(403);
}, 120_000);
