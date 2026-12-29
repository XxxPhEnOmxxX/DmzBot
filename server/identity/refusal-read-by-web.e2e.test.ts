// What the web takes for "this person may not ask that" (src/lib/admin-scope.ts), against the real server's own refusals.
import { afterAll, beforeAll, expect, it } from "vitest";

import { lacksAdminScope } from "../../src/lib/admin-scope.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer, member: string;
const asked = async (who: string, method: string, path: string) => {
  const { status, body } = await server.answer(method, path, who);
  return { status, refused: lacksAdminScope(Object.assign(new Error("x"), { status, body })) };
};
beforeAll(async () => { server = await startIdentityServer({}); member = server.cookieFor(["bots.create"]); }, 180_000);
afterAll(async () => { await server?.stop(); });

it.each(["/api/connectors/connected", "/api/connectors/catalog", "/api/updates/clis", "/api/updates/server"])("%s refuses a member in a way the web knows", async (path) => {
  expect(await asked(member, "GET", path)).toEqual({ status: 403, refused: true });
  expect((await asked(server.ownerCookie(), "GET", path)).refused).toBe(false);
});

it.each(["/api/instances", "/api/limit-resets", "/api/live/call"])("%s answers a member", async (path) => {
  expect(await asked(member, "GET", path)).toEqual({ status: 200, refused: false });
});

it("so does deleting another person's bot", async () => {
  const { bot } = (await server.answer("POST", "/api/bots", server.ownerCookie(), {}, { name: "Dele" })).body as { bot: { id: string } };
  await server.answer("PUT", `/api/bots/${bot.id}/access`, server.ownerCookie(), {}, { everyone: "chat", people: {} });
  expect(await asked(member, "DELETE", `/api/bots/${bot.id}`)).toEqual({ status: 403, refused: true });
});
