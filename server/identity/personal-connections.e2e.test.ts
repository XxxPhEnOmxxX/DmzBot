// Personal connections on the real server in server mode (2026-12-17-21): wired to identity.db, and with no bot box in
// this fixture, locked. Two people, neither of them seeing the other's.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; defaultBot?: { person?: string } };
const MINE = "/api/team/my-connections";

describe("personal connections on a server whose bot box is not on", () => {
  let server: IdentityServer;
  let ana: string, bia: string;
  const dmzBot = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.defaultBot)!.id;
  const mine = async (cookie: string) => (await server.answer("GET", MINE, cookie)).body as { available?: boolean; bots?: Array<{ id: string }> };

  beforeAll(async () => {
    server = await startIdentityServer();
    ana = server.cookieFor(["bots.manage", "connections.own"]);
    bia = server.cookieFor(["bots.manage", "connections.own"]);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("answers each signed-in person with her own bots, never the other's DmzBot", async () => {
    const [anas, bias] = [await dmzBot(ana), await dmzBot(bia)];
    const [hers, theirs] = [await mine(ana), await mine(bia)];
    expect(hers.available).toBe(false);
    expect(hers.bots!.map((bot) => bot.id)).toContain(anas);
    expect(hers.bots!.map((bot) => bot.id)).not.toContain(bias);
    expect(theirs.bots!.map((bot) => bot.id)).not.toContain(anas);
    expect((await server.answer("PUT", `${MINE}/bots/${anas}`, bia, {}, { allowed: true })).status).toBe(404);
  });

  it("takes no account and keeps nothing for anyone", async () => {
    const refused = await server.answer("POST", `${MINE}/apps/gmail/connect`, ana, {}, {});
    expect(refused).toMatchObject({ status: 409, body: { code: "connections_unavailable" } });
    // Settings is the administrator's screen, and it never falls back to the company's account for her Gmail.
    expect((await server.answer("POST", "/api/connectors/gmail/authorize", ana, {}, {})).status).toBe(403);
    expect(await server.answer("POST", "/api/connectors/gmail/authorize", server.ownerCookie(), {}, {})).toMatchObject({ status: 409, body: { code: "connections_unavailable" } });
    // The server's own data folder, beside the fake engine's dump.
    expect(existsSync(join(dirname(server.dumpPath), "people-connections", "project-apps.json"))).toBe(false);
  });
});
