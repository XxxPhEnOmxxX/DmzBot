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

  it("refuses, saying why, the undo that would resume a link of a group archived since or release to it", async () => {
    const apply = async (operation: object) => {
      const { mark } = await ok(owner, "POST", "/api/studio/preview", { operations: [operation] });
      return ok(owner, "POST", "/api/studio/apply", { operations: [operation], mark });
    };
    await ok(owner, "POST", "/api/mcp/servers", { name: "notas", command: process.execPath, args: ["--version"] });
    await ok(owner, "PATCH", "/api/mcp/servers/notas", { enabled: true });
    await ok(owner, "PUT", "/api/resource-grants/mcp/notas", { scope: "bots", bots: [], groups: [] });
    const closed = (await ok(owner, "POST", "/api/org/units", { name: "Arquivo" })).unit.id as string;
    await apply({ op: "add_person", group: closed, person: (await ok(rui, "GET", "/api/identity/me")).person.id, role: "responsible" });
    await apply({ op: "create_agent_link", from: { kind: "group", id: closed }, to: { kind: "group", id: tax } });
    const link = ((await ok(owner, "GET", "/api/agent-links")).links as { id: string; state: string }[]).find((one) => one.state !== "ended")!.id;
    const { change: paused } = await apply({ op: "pause_agent_link", link });
    const resource = { family: "mcp", name: "notas", node: `unit:${closed}` };
    await apply({ op: "release_resource", ...resource });
    const { change: withdrawn } = await apply({ op: "withdraw_resource", ...resource });
    await apply({ op: "archive_group", group: closed });

    for (const verb of ["preview", "undo"]) {
      expect(await call(owner, "POST", `/api/studio/changes/${paused}/${verb}`)).toMatchObject({ status: 409, body: { error: "Paused: the group was archived" } });
      expect(await call(owner, "POST", `/api/studio/changes/${withdrawn}/${verb}`)).toMatchObject({ status: 409, body: { code: "gone" } });
    }
    expect((await history(owner)).rows.find((one) => one.id === withdrawn)).toMatchObject({ undoable: false });
    await apply({ op: "end_agent_link", link });
  }, 60_000);

  it("undoes a change that names a group archived since, which is why no line of a gone group loses its undo", async () => {
    const apply = async (operation: object) => {
      const { mark } = await ok(owner, "POST", "/api/studio/preview", { operations: [operation] });
      return ok(owner, "POST", "/api/studio/apply", { operations: [operation], mark });
    };
    const closed = (await ok(owner, "POST", "/api/org/units", { name: "Cobrança" })).unit.id as string;
    await apply({ op: "add_person", group: closed, person: (await ok(rui, "GET", "/api/identity/me")).person.id, role: "responsible" });
    const { change } = await apply({ op: "create_agent_link", from: { kind: "group", id: closed }, to: { kind: "group", id: tax } });
    await apply({ op: "archive_group", group: closed });
    // The link lives and no screen shows it, so the history does not tell this line: the undo is by the change's id.
    expect((await history(owner)).rows.map((one) => one.id)).not.toContain(change);
    const seen = await ok(owner, "POST", `/api/studio/changes/${change}/preview`);
    await ok(owner, "POST", `/api/studio/changes/${change}/undo`, { mark: seen.mark });
    expect((await history(owner)).rows.find((one) => one.id === change)).toMatchObject({ undoable: false, undone: expect.anything() });
    expect(((await ok(owner, "GET", "/api/agent-links")).links as { state: string }[]).filter((one) => one.state !== "ended")).toEqual([]);
  }, 60_000);
});
