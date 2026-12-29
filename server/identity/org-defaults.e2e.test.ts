// A group's defaults for new bots on the real server (ADR 0014; 2026-12-13-11 F6a3).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-org-defaults-"));
const dump = join(folder, "spawn.json");
/** Lets the fake engine end its turn; an interrupt would also dismiss the open cards. */
const release = join(folder, "release");
let server: IdentityServer;
let owner: string, gina: string, caio: string;

type Any = Record<string, any>;
const me = async (cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string };
const unit = async (name: string, parentId?: string) => ((await server.answer("POST", "/api/org/units", owner, {}, { name, ...(parentId ? { parentId } : {}) })).body as Any).unit.id as string;
const read = (cookie: string, id: string) => server.answer("GET", `/api/org/units/${id}/defaults`, cookie);
const write = (cookie: string, id: string, body: unknown) => server.answer("PUT", `/api/org/units/${id}/defaults`, cookie, {}, body);
const create = (cookie: string, body: object) => server.answer("POST", "/api/bots", cookie, {}, withOnly(body, "teamwork", "setup"));
const bots = async () => ((await server.answer("GET", "/api/bots", owner)).body as Any).bots as Any[];

const groupRows = async (botId: string) => (((await server.answer("GET", "/api/admin-activity?what=all&limit=100", owner)).body as Any).entries as Any[])
  .filter((row) => row.action === "unit.update" && row.target?.id === botId);
const unitOf = async (botId: string) => ((await server.answer("GET", "/api/org", owner)).body as Any).movable.find((one: Any) => one.id === botId)?.unitId;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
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

describe("a bot the Chief makes in a group", () => {
  type Turn = { threadId: string; token: string };
  const say = async (cookie: string, botId: string, text: string): Promise<Turn> => {
    const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, { title: text })).body as Any).task.threadId as string;
    rmSync(dump, { force: true });
    expect((await server.answer("POST", `/api/bots/${botId}/messages`, cookie, {}, { text, threadId })).status).toBeLessThan(300);
    return await vi.waitFor(() => {
      const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain("DMZ_COMMS_TOKEN");
      const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
      expect(seen.cwd).toContain(threadId);
      return { threadId, token: seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN! };
    }, { timeout: 30_000, interval: 100 });
  };
  const call = (turn: Turn, method: string, path: string, body?: unknown) => server.answer(method, `/api/internal/${path}`, undefined, { authorization: `Bearer ${turn.token}` }, body);
  const settle = async (turn: Turn) => {
    writeFileSync(release, "");
    await vi.waitFor(async () => expect((await call(turn, "GET", "agents")).status).toBe(401), { timeout: 30_000, interval: 100 });
    rmSync(release);
  };

  it("starts with the group's defaults, four a turn at most, undone like any creation, and nobody without the permission gets one", async () => {
    const south = await unit("Counter");
    const gid = (await me(gina)).id;
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${gid}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await write(owner, south, { capabilityProfile: "support", approvalMode: "auto" })).status).toBe(200);
    const chief = ((await create(owner, { name: "Chefia", section: "Ops", visibility: "everyone" })).body as Any).bot.id as string;
    expect((await server.answer("PATCH", `/api/bots/${chief}`, owner, {}, { approvalMode: "ask" })).status).toBe(200);
    // Chefia creates for the group as its coordinator.
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${(await me(owner)).id}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${chief}/unit`, owner, {}, { unitId: south })).status).toBe(200);
    expect((await server.answer("PUT", `/api/org/units/${south}/coordinator`, owner, {}, { botId: chief })).status).toBe(200);
    const turn = await say(owner, chief, "make the counter clerk");
    expect((await call(turn, "GET", `team-setup-catalog?defaults_of=${south}`)).body).toMatchObject({ defaults: { capabilityProfile: "support" } });
    const make = (name: string, group: string) => call(turn, "POST", "create-bot", { fromBotId: chief, fromThreadId: turn.threadId, name, role: "Counter", instructions: "Serve.", group });
    const open = server.stream(gina);
    await open.waitFor((one) => one.event === "hello");
    const made = await make("Clerk", "Counter");
    expect(made, JSON.stringify(made.body)).toMatchObject({ status: 201, body: { state: "applied" } });
    // Open screens are told, as for a bot the person makes in the group.
    expect((await open.waitFor((one) => one.event === "org", 5_000)).data).toHaveProperty("version");
    open.close();
    expect((made.body as Any).detail).toContain('Group: "Counter"');
    for (const name of ["B", "C", "D"]) expect((await make(name, south)).status).toBe(201);
    expect((await make("E", south)).status).toBe(429);
    const clerk = (await bots()).find((one) => one.name === "Clerk")!;
    // The group says Auto, and who made it asks: it is never more open than its maker.
    expect(clerk).toMatchObject({ approvalMode: "ask", capabilityProfile: "support", soul: "Serve." });
    expect(await unitOf(clerk.id)).toBe(south);
    // Activity says which group each was born in, as for a bot made on the screen, put down to who asked.
    await vi.waitFor(async () => expect(await groupRows(clerk.id)).toMatchObject([
      { what: "visibility", action: "unit.update", target: { name: "Clerk" }, before: { unitId: null }, after: { unitId: south }, who: expect.stringMatching(/./) },
    ]));
    await settle(turn);
    expect((await server.answer("POST", `/api/threads/${turn.threadId}/undo`, owner, {}, { requestId: (made.body as Any).requestId })).status).toBe(200);
    expect((await bots()).some((one) => one.name === "Clerk")).toBe(false);

    const theirs = await say(gina, chief, "make me one");
    const before = (await bots()).length;
    const refused = await call(theirs, "POST", "create-bot", { fromBotId: chief, fromThreadId: theirs.threadId, name: "Nope", role: "Counter", instructions: "Serve.", group: south });
    expect(refused.status).toBe(403);
    expect((await bots()).length).toBe(before);
    await settle(theirs);
  }, 180_000);
});
