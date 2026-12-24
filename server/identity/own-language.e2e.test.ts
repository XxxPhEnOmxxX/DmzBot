// A person's own language on the real server in server mode: kept on the account, read by both session routes, and
// changed by that person alone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const languageOf = async (server: IdentityServer, cookie: string) => [
  (await server.answer("GET", "/api/identity/me", cookie)).body.language,
  (await server.answer("GET", "/api/auth/session", cookie)).body.language,
];
const choose = (server: IdentityServer, cookie: string | undefined, body: unknown) =>
  server.answer("POST", "/api/identity/me/language", cookie, {}, body);

describe("a person's own language on a server", () => {
  let server: IdentityServer;
  let ana: string, bia: string;

  beforeAll(async () => {
    server = await startIdentityServer();
    ana = server.cookieFor([]);
    bia = server.cookieFor([]);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is automatic until the person picks one", async () => {
    expect(await languageOf(server, ana)).toEqual(["", ""]);
  });

  it("is changed by the person, for themselves only, and can go back to automatic", async () => {
    const saved = await choose(server, ana, { language: "pt-br" });
    expect([saved.status, saved.body.language]).toEqual([200, "pt-br"]);
    expect(await languageOf(server, ana)).toEqual(["pt-br", "pt-br"]);
    expect(await languageOf(server, bia)).toEqual(["", ""]);
    expect((await choose(server, ana, { language: "" })).status).toBe(200);
    expect(await languageOf(server, ana)).toEqual(["", ""]);
  });

  it("refuses what is not a language tag, another person's id, and nobody", async () => {
    for (const body of [{ language: "português" }, { language: "x".repeat(17) }, { language: 7 }, {}, { language: "en", personId: "other" }]) {
      expect((await choose(server, ana, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await choose(server, undefined, { language: "en" })).status).toBe(401);
    expect(await languageOf(server, ana)).toEqual(["", ""]);
  });
});
