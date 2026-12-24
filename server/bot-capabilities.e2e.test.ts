// Against the real server in server mode: who reads a bot's capabilities, and that they follow its switches.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 120_000);
afterAll(async () => { await server?.stop(); });

it("answers the bot's owner and who manages bots, and nobody who only talks to it", async () => {
  const ana = server.cookieFor(["bots.create"]), manager = server.cookieFor(["bots.manage"]), bia = server.cookieFor([]);
  const made = await server.answer("POST", "/api/bots", server.ownerCookie(), {}, { name: "Shared", visibility: "everyone" });
  const own = await server.answer("POST", "/api/bots", ana, {}, { name: "Hers" });
  const path = (answer: typeof made) => `/api/bots/${(answer.body.bot as { id: string }).id}`;
  const read = async (bot: typeof made, cookie: string) => (await server.answer("GET", `${path(bot)}/capabilities`, cookie)).status;
  expect(await read(own, ana)).toBe(200);
  expect(await read(made, manager)).toBe(200);
  expect(await read(made, bia)).toBe(403);
  expect(await read(made, ana), "her own bot is not this one").toBe(403);

  const listed = async () => (await server.answer("GET", `${path(own)}/capabilities`, ana)).body.capabilities as { id: string; on: boolean; tokens: number }[];
  const before = await listed();
  expect(before.every((one) => one.on)).toBe(true);
  expect(before.find((one) => one.id === "automations")!.tokens).toBeGreaterThan(0);
  expect((await server.answer("PATCH", path(own), ana, {}, { toolsOff: ["automations"], memoryEnabled: false })).status).toBe(200);
  expect((await listed()).filter((one) => !one.on).map((one) => one.id)).toEqual(["memory", "automations"]);
}, 120_000);
