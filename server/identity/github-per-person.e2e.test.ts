// The GitHub sign-in on the real server in server mode (2026-12-17-21): each person is answered about their own, the
// administrator's included, and nothing is taken while the bot box is off. No call reaches GitHub.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const PATH = "/api/github/sign-in";
const PASTED = ["github", "pat", "11FIXTURE0", "q".repeat(40)].join("_");

describe("each person's GitHub on a server", () => {
  let server: IdentityServer;
  let admin: string, member: string;

  beforeAll(async () => {
    server = await startIdentityServer();
    admin = server.cookieFor(["bots.manage", "connections.own"]);
    member = server.cookieFor([]);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("answers an administrator about their own sign-in, and says nothing can be connected with the box off", async () => {
    const status = await server.answer("GET", PATH, admin);
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ state: "signed-out", personal: true, unavailable: true });
    const saved = await server.answer("POST", `${PATH}/token`, admin, {}, { token: PASTED });
    expect(saved.status).toBe(409);
    expect(JSON.stringify(saved.body)).not.toContain(PASTED);
  });

  it("answers a member who holds connections.own about their own, without bots.manage", async () => {
    const own = await server.answer("GET", PATH, server.cookieFor(["connections.own"]));
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ state: "signed-out", personal: true, unavailable: true });
  });

  it("is refused to a member without connections.own, and without a session", async () => {
    expect((await server.answer("GET", PATH, member)).status).toBe(403);
    expect((await server.answer("GET", PATH, undefined)).status).toBe(401);
  });
});
