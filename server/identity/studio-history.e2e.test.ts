// The history of the changes of the Studio on the real server in server mode (2026-12-27-88, U6): each person reads of
// it only what their own screen shows them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { StudioHistory } from "../../shared/studio-history.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, rui: string, lia: string, gil: string, pay: string, tax: string, till: string;

const call = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  return { status, body: answer as any };
};
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await call(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const history = async (cookie: string, query = ""): Promise<StudioHistory> => ok(cookie, "GET", `/api/studio/changes${query}`);
const lines = async (cookie: string, query = "") => (await history(cookie, query)).rows.flatMap((row) => row.lines);

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  [rui, lia, gil] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor([])];
  const unit = async (name: string) => (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
  [pay, tax] = [await unit("Contas"), await unit("Fiscal")];
  const id = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
  await ok(owner, "PUT", `/api/org/units/${pay}/people/${await id(rui)}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${tax}/people/${await id(lia)}`, { role: "responsible" });
  till = (await ok(owner, "POST", "/api/bots", { name: "Caixa" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${till}/unit`, { unitId: pay });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the history of the Studio", () => {
  it("is for a signed-in person, each reading what their screen shows", async () => {
    expect((await call("", "GET", "/api/studio/changes")).status).toBe(401);
    expect(await lines(owner)).toEqual(expect.arrayContaining(['Moved Caixa to "Contas".', 'Created the group "Contas".', 'Created the group "Fiscal".']));
    const fiscal = await history(lia);
    expect(fiscal.rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(fiscal)).not.toMatch(/Contas|Caixa|rui/i);
    expect(await history(gil)).toEqual({ rows: [] });
  }, 60_000);

  it("is filtered by a node and paged by what came before", async () => {
    const filtered = await history(rui, `?node=${encodeURIComponent(`bot:${till}`)}`);
    expect(filtered.rows.flatMap((row) => row.lines)).toEqual(['Moved Caixa to "Contas".']);
    expect(await history(lia, `?node=${encodeURIComponent(`unit:${pay}`)}`)).toEqual({ rows: [] });
    const all = (await history(owner)).rows;
    expect((await history(owner, `?before=${all[0]!.id}`)).rows.map((row) => row.id)).toEqual(all.slice(1).map((row) => row.id));
    expect(await history(owner, "?before=nothing")).toEqual({ rows: [] });
  }, 60_000);
});
