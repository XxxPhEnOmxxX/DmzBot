// The Studio's operations on the real server in server mode (2026-12-27-85): previewed, applied with a yes and undone by
// a person at the screen.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { studioViewSchema, type StudioView } from "../../shared/studio.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, rui: string, lia: string, pay: string, tax: string, bot: string;

const call = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  return { status, body: answer as any };
};
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await call(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const studio = async (cookie: string): Promise<StudioView> => studioViewSchema.parse(await ok(cookie, "GET", "/api/studio"));
const parentOf = async (node: string) => (await studio(owner)).places.find((place) => place.node === node)?.parent;
const texts = (lines: { text: string }[]) => lines.map((line) => line.text).join("\n");
const move = (group: string) => [{ op: "move_bot", bot, group }];

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  rui = server.cookieFor([]);
  lia = server.cookieFor([]);
  const { id } = (await ok(rui, "GET", "/api/identity/me")).person;
  const unit = async (name: string) => (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
  [pay, tax] = [await unit("Contas"), await unit("Fiscal")];
  for (const group of [pay, tax]) await ok(owner, "PUT", `/api/org/units/${group}/people/${id}`, { role: "responsible" });
  bot = (await ok(owner, "POST", "/api/bots", { name: "Conciliador" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: pay });
  for (const name of ["notas", "planilha"]) {
    await ok(owner, "POST", "/api/mcp/servers", { name, command: process.execPath, args: ["--version"] });
    await ok(owner, "PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  }
  await ok(owner, "PUT", "/api/resource-grants/mcp/planilha", { scope: "bots", bots: [], groups: [pay] });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("moving a bot from the screen", () => {
  it("shows the responsible what it gives and takes, waits for their yes, and is undone", async () => {
    const seen = await ok(rui, "POST", "/api/studio/preview", { operations: move(tax) });
    expect(seen).toMatchObject({ confirm: true, undoable: true });
    expect(texts(seen.losses)).toContain("planilha");
    expect(await parentOf(`bot:${bot}`)).toBe(`unit:${pay}`);

    expect(await call(rui, "POST", "/api/studio/apply", { operations: move(tax) })).toMatchObject({ status: 409, body: { code: "confirm", preview: { mark: seen.mark } } });
    await ok(owner, "PUT", "/api/resource-grants/mcp/notas", { scope: "bots", bots: [], groups: [tax] });
    const changed = await call(rui, "POST", "/api/studio/apply", { operations: move(tax), mark: seen.mark });
    expect(changed).toMatchObject({ status: 409, body: { code: "changed", error: expect.any(String) } });
    expect(texts(changed.body.preview.gains)).toContain("notas");

    const done = await ok(rui, "POST", "/api/studio/apply", { operations: move(tax), mark: changed.body.preview.mark });
    expect(done).toEqual({ change: expect.any(String), undoable: true });
    expect(await parentOf(`bot:${bot}`)).toBe(`unit:${tax}`);
    expect(await call(lia, "POST", `/api/studio/changes/${done.change}/undo`)).toMatchObject({ status: 404 });
    await ok(rui, "POST", `/api/studio/changes/${done.change}/undo`);
    expect(await parentOf(`bot:${bot}`)).toBe(`unit:${pay}`);
    expect(await call(rui, "POST", `/api/studio/changes/${done.change}/undo`)).toMatchObject({ status: 409, body: { code: "undone" } });
  }, 60_000);

  it("is refused to who may not, and to a script", async () => {
    expect((await call(lia, "POST", "/api/studio/preview", { operations: move(tax) })).status).toBeGreaterThanOrEqual(403);
    expect(await call(rui, "POST", "/api/studio/apply", { operations: [{ op: "create_group", name: "Sul" }] })).toMatchObject({ status: 403, body: { code: "denied" } });
    expect(await call(owner, "POST", "/api/studio/apply", { operations: [{ op: "move_bot" }] })).toMatchObject({ status: 400, body: { code: "invalid" } });
  });
});

describe("arranging from the screen", () => {
  it("is the same order for everyone, and stays with a responsible's branch", async () => {
    const order = async (cookie: string) => (await studio(cookie)).places.filter((place) => place.node.startsWith("unit:") && place.parent === "company").sort((a, b) => a.order! - b.order!).map((place) => [place.node, place.side]);
    const first = [{ op: "arrange", node: `unit:${tax}`, parent: "company", after: null, side: "left" }];
    expect(await call(rui, "POST", "/api/studio/apply", { operations: first })).toMatchObject({ status: 403, body: { code: "denied" } });
    await ok(owner, "POST", "/api/studio/apply", { operations: first });
    for (const cookie of [owner, lia]) expect(await order(cookie)).toEqual([[`unit:${tax}`, "left"], [`unit:${pay}`, undefined]]);
    await ok(rui, "POST", "/api/studio/apply", { operations: [{ op: "arrange", node: `bot:${bot}`, parent: `unit:${pay}`, after: null }] });
  });
});

describe("resources, tools left out and pauses from the screen", () => {
  const apply = async (cookie: string, operation: object) => {
    const { mark } = await ok(cookie, "POST", "/api/studio/preview", { operations: [operation] });
    return ok(cookie, "POST", "/api/studio/apply", { operations: [operation], mark });
  };
  const tool = async (name: string) => (await studio(owner)).items.find((item) => item.holder === `bot:${bot}` && item.family === "mcp" && item.name === name);
  const state = async (node: string) => (await studio(owner)).nodes.find((one) => one.id === node)?.state;

  it("releases to a group, blocks in the bot without touching the release, and unblocks", async () => {
    const release = { op: "release_resource", family: "mcp", name: "notas", node: `unit:${pay}` };
    expect(await call(rui, "POST", "/api/studio/preview", { operations: [release] })).toMatchObject({ status: 403 });
    expect(await call(owner, "POST", "/api/studio/apply", { operations: [release] })).toMatchObject({ status: 409, body: { code: "confirm" } });
    expect(await call(owner, "POST", "/api/studio/apply", { operations: [release, ...move(tax)] })).toMatchObject({ status: 400, body: { code: "mixed" } });
    await apply(owner, release);
    expect((await tool("notas"))?.origin).toEqual({ kind: "inherited", from: `unit:${pay}` });

    const block = { op: "set_bot_servers", bot, server: "notas", blocked: true };
    await ok(rui, "POST", "/api/studio/apply", { operations: [block] });
    expect((await tool("notas"))?.origin.kind).toBe("blocked");
    expect((await tool("planilha"))?.origin.kind).toBe("inherited");
    expect((await ok(owner, "GET", "/api/resource-grants")).grants["mcp:notas"].groups).toContain(pay);
    await apply(rui, { ...block, blocked: false });
    expect((await tool("notas"))?.origin.kind).toBe("inherited");
    const rows = (await ok(owner, "GET", "/api/admin-activity")).entries as { action: string; changed?: string[] }[];
    expect(rows.filter((row) => row.action === "bot.update" && row.changed?.includes("mcpServers"))).toHaveLength(2);
  }, 60_000);

  it("pauses a group, which shows on the bots below", async () => {
    const pause = { op: "pause", node: `unit:${pay}`, paused: true };
    expect(await call(lia, "POST", "/api/studio/apply", { operations: [pause] })).toMatchObject({ status: 403 });
    const { change } = await ok(rui, "POST", "/api/studio/apply", { operations: [pause] });
    expect([await state(`unit:${pay}`), await state(`bot:${bot}`)]).toEqual(["paused", "paused"]);
    await ok(rui, "POST", `/api/studio/changes/${change}/undo`);
    expect([await state(`unit:${pay}`), await state(`bot:${bot}`)]).toEqual([undefined, undefined]);
  }, 60_000);
});
