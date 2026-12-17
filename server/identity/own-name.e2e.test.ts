// A person's own name on the real server in server mode: changed by themselves alone, audited, and seen by the others.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Person = { id: string; email: string; name: string };

const meOf = async (server: IdentityServer, cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as Person;
const rename = (server: IdentityServer, cookie: string | undefined, body: unknown, headers: Record<string, string> = {}) =>
  server.answer("POST", "/api/identity/me/name", cookie, headers, body);
const renames = (server: IdentityServer) => server.database((db) =>
  (db.prepare("SELECT at, actor, target, details FROM audit WHERE event = 'person.renamed' ORDER BY seq").all() as { at: number; actor: string; target: string; details: string }[])
    .map((line) => ({ ...line, details: JSON.parse(line.details) as { from: string; to: string } })));

describe("a person's own name on a server", () => {
  let server: IdentityServer;
  let ana: string, bia: string, admin: string;

  beforeAll(async () => {
    server = await startIdentityServer();
    ana = server.cookieFor(["tokens.create"]);
    bia = server.cookieFor([]);
    admin = server.cookieFor(["people.manage", "audit.view"]);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is changed by the person, spaces normalized, and the others see it", async () => {
    const before = await meOf(server, ana);
    const other = await meOf(server, bia);
    const saved = await rename(server, ana, { name: "  Ana \t  Clara\nSouza " });
    expect(saved.status).toBe(200);
    expect((saved.body.person as Person).name).toBe("Ana Clara Souza");
    expect((await meOf(server, ana)).name).toBe("Ana Clara Souza");
    expect((await meOf(server, bia)).name).toBe(other.name);
    const listed = (await server.answer("GET", "/api/team/people", bia)).body.people as { name: string; email: string }[];
    expect(listed.find((one) => one.email === before.email)?.name).toBe("Ana Clara Souza");
    expect(renames(server)).toEqual([{ at: expect.any(Number), actor: before.id, target: before.id, details: { from: before.name, to: "Ana Clara Souza" } }]);
  });

  it("writes no line when nothing changes", async () => {
    const lines = renames(server).length;
    expect((await rename(server, ana, { name: "Ana  Clara Souza" })).status).toBe(200);
    expect(renames(server)).toHaveLength(lines);
  });

  it("changes nobody else's name, whoever asks", async () => {
    const [mine, other] = [await meOf(server, ana), await meOf(server, bia)];
    for (const cookie of [ana, admin]) {
      for (const extra of [{ id: other.id }, { personId: other.id }, { email: other.email }]) {
        expect((await rename(server, cookie, { name: "Taken Over", ...extra })).status).toBe(400);
      }
    }
    expect((await server.answer("POST", `/api/identity/people/${other.id}/name`, admin, {}, { name: "Taken Over" })).status).not.toBe(200);
    expect((await meOf(server, bia)).name).toBe(other.name);
    expect((await meOf(server, ana)).name).toBe(mine.name);
  });

  it("refuses a blank, oversized or control-character name", async () => {
    const mine = await meOf(server, ana);
    for (const name of ["", "   ", "x".repeat(81), "Ana\u0000Souza", "Ana\u202eSouza", 7]) {
      expect((await rename(server, ana, { name })).status, JSON.stringify(name)).toBe(400);
    }
    expect((await meOf(server, ana)).name).toBe(mine.name);
  });

  it("is refused without a session and to the person's own script token", async () => {
    const mine = await meOf(server, ana);
    expect((await rename(server, undefined, { name: "No Session" })).status).toBe(401);
    server.database((db) => db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()));
    const made = await server.answer("POST", "/api/identity/me/tokens", ana, {}, { name: "script", days: 30, permissions: [] });
    expect(made.status).toBe(200);
    const refused = await rename(server, undefined, { name: "By Script" }, { authorization: `Bearer ${made.body.token as string}` });
    expect(refused.status).toBe(403);
    expect((await meOf(server, ana)).name).toBe(mine.name);
  });
});
