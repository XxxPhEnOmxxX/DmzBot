// A group's defaults for new bots on the real server (ADR 0014; 2026-12-13-11 F6a3).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-org-defaults-"));
const dump = join(folder, "spawn.json");
let server: IdentityServer;
let owner: string, gina: string, caio: string;

type Any = Record<string, any>;
const me = async (cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string };
const unit = async (name: string, parentId?: string) => ((await server.answer("POST", "/api/org/units", owner, {}, { name, ...(parentId ? { parentId } : {}) })).body as Any).unit.id as string;
const read = (cookie: string, id: string) => server.answer("GET", `/api/org/units/${id}/defaults`, cookie);
const write = (cookie: string, id: string, body: unknown) => server.answer("PUT", `/api/org/units/${id}/defaults`, cookie, {}, body);
const create = (cookie: string, body: unknown) => server.answer("POST", "/api/bots", cookie, {}, body);
const bots = async () => ((await server.answer("GET", "/api/bots", owner)).body as Any).bots as Any[];

const unitOf = async (botId: string) => ((await server.answer("GET", "/api/org", owner)).body as Any).movable.find((one: Any) => one.id === botId)?.unitId;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump });
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  caio = server.cookieFor(["bots.create"]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("a group's defaults for new bots", () => {
  it("are written by who manages the group, and a bot made in the group starts with them, the request winning", async () => {
    const company = await unit("Company"), south = await unit("South", company);
    const gid = (await me(gina)).id;
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${gid}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await write(owner, company, { approvalMode: "auto", soul: "Company words." })).status).toBe(200);
    expect((await write(gina, south, { soul: "South words.", capabilityProfile: "support" })).status).toBe(200);
    expect((await write(gina, company, { soul: "not mine" })).status).toBe(403);
    expect((await read(gina, company)).status).toBe(403);
    expect((await write(caio, south, {})).status).toBe(403);
    expect((await write(gina, south, { mcpServers: ["x"] })).status).toBe(400);
    expect((await read(gina, south)).body).toMatchObject({
      own: { soul: "South words.", capabilityProfile: "support" },
      effective: { soul: "South words.", capabilityProfile: "support", approvalMode: "auto" },
    });
    const audit = JSON.stringify((await server.answer("GET", "/api/identity/audit?limit=50", server.cookieFor(["audit.view"]))).body);
    expect(audit).toContain("org.defaults-changed");
    expect(audit).not.toContain("words");
    const moves = () => server.answer("GET", "/api/identity/audit?limit=50", server.cookieFor(["audit.view"])).then((answered) => JSON.stringify(answered.body));

    const plain = await create(owner, { name: "Plain", unitId: south });
    expect(plain.status).toBe(201);
    expect((plain.body as Any).bot).toMatchObject({ soul: "South words.", approvalMode: "auto", capabilityProfile: "support" });
    expect(await unitOf((plain.body as Any).bot.id)).toBe(south);
    expect(await moves()).toContain("org.bot-moved");
    const asked = await create(owner, { name: "Asked", unitId: south, settings: { soul: "Mine.", approvalMode: "ask" } });
    expect((asked.body as Any).bot).toMatchObject({ soul: "Mine.", approvalMode: "ask", capabilityProfile: "support" });
    // The screen sends the whole draft itself and takes no saved default; the restriction still holds.
    const screen = await create(owner, { name: "Screen", unitId: south, useDefaults: false });
    expect((screen.body as Any).bot).toMatchObject({ soul: "", capabilityProfile: "support" });
    expect((screen.body as Any).bot.approvalMode).not.toBe("auto");

    // Changing the default touches no bot already there, and a bot put in the group later takes none of it.
    expect((await write(gina, south, { soul: "New words." })).status).toBe(200);
    expect((await bots()).find((one) => one.name === "Plain")).toMatchObject({ soul: "South words.", capabilityProfile: "support" });
    const loose = ((await create(owner, { name: "Loose" })).body as Any).bot;
    expect((await server.answer("PUT", `/api/bots/${loose.id}/unit`, owner, {}, { unitId: south })).status).toBe(200);
    expect((await bots()).find((one) => one.name === "Loose")).toMatchObject({ soul: "" });
    expect(await unitOf(loose.id)).toBe(south);
  }, 120_000);

  it("make no bot at all for who may not put a bot in the group, and give such a person nothing by default", async () => {
    const east = await unit("East"), before = (await bots()).length;
    const gid = (await me(gina)).id, cid = (await me(caio)).id;
    expect((await server.answer("PUT", `/api/org/units/${east}/people/${gid}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/org/units/${east}/people/${cid}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await write(owner, east, { approvalMode: "auto" })).status).toBe(200);
    for (const cookie of [gina, caio]) expect((await create(cookie, { name: "Nope", unitId: east })).status).toBe(403);
    expect((await create(owner, { name: "Nope", unitId: "no-such" })).status).toBe(404);
    const empty = await unit("Empty");
    expect((await create(owner, { name: "Nope", unitId: empty })).status).toBe(409);
    expect((await server.answer("DELETE", `/api/org/units/${empty}`, owner)).status).toBe(200);
    expect((await create(owner, { name: "Nope", unitId: empty })).status).toBe(404);
    expect((await bots()).length).toBe(before);
    // Who may only make bots makes one outside any group, at the level such a person gets.
    const own = await create(caio, { name: "Caio's" });
    expect(own.status).toBe(201);
    expect((own.body as Any).bot.approvalMode).not.toBe("auto");
  }, 120_000);
});
