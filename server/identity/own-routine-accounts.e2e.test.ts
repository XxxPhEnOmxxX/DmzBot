// A routine uses the connections of whoever made it, and no one else's (2026-12-17-21, 17-30): on a real server with
// two people and a fake Composio project, across a real restart of the server.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startFakeComposioProject, type FakeComposioProject } from "../testing/fake-composio-project.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type Run = { id: string; routineId: string; status: string; threadId?: string; output?: string; outputCode?: string };
type Mounted = Record<string, { env: Record<string, string> }>;

describe("a routine's connections", () => {
  let server: IdentityServer;
  let fake: FakeComposioProject;
  let ana: string, bia: string, anasUser: string, biasUser: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-own-routine-"));
  const gate = join(dir, "finish");

  const ok = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const answer = await server.answer(method, path, cookie, {}, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const dmzBot = async (cookie: string) => ((await ok(cookie, "GET", "/api/bots")).bots as Bot[]).find((bot) => bot.defaultBot)!;
  const make = async (cookie: string, botId: string, name: string, extra: Record<string, unknown> = {}) =>
    ((await ok(cookie, "POST", "/api/routines", { name, prompt: `Work on ${name}.`, botId, runOn: "computer", enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, ...extra })) as { routine: { id: string } }).routine.id;
  const runNow = async (cookie: string, id: string) => ((await ok(cookie, "POST", `/api/routines/${id}/run`)) as { run: Run }).run;
  const ended = async (cookie: string, run: Run) => {
    const current = async () => ((await ok(cookie, "GET", "/api/routines")).runs as Run[]).find((one) => one.id === run.id);
    await expect.poll(async () => (await current())?.status, { timeout: 30_000 }).toMatch(/completed|failed/);
    return (await current())!;
  };
  const usersSince = (from: number) => new Set(fake.toolCalls.slice(from).map((done) => done.user));
  const mounted = (): Mounted | undefined => {
    try { return (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig?: { mcpServers?: Mounted } }).mcpConfig?.mcpServers; } catch { return undefined; }
  };

  beforeAll(async () => {
    fake = await startFakeComposioProject("ak_fake_project");
    fake.respond = (user, slug) => {
      if (slug === "GMAIL_GET_PROFILE") return { successful: true, data: { emailAddress: `${user}@example.test` } };
      if (slug === "GMAIL_FETCH_EMAILS") return { successful: true, data: { messages: [] } };
      return { successful: true, data: { as: user } };
    };
    server = await startIdentityServer({
      DMZ_TEST_BOT_BOX_KEY: "TestOnly_own-routine_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
      DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api,
      FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
    });
    await ok(server.ownerCookie(), "PATCH", "/api/config", { composio: { apiKey: "ak_fake_project" } });
    ana = server.cookieFor(["bots.manage", "bots.create", "connections.own", "routines.create"]);
    bia = server.cookieFor(["bots.manage", "bots.create", "connections.own", "routines.create"]);
    for (const [cookie, set] of [[ana, (user: string) => { anasUser = user; }], [bia, (user: string) => { biasUser = user; }]] as const) {
      await dmzBot(cookie);
      await ok(cookie, "POST", "/api/team/my-connections/apps/gmail/connect");
      const user = fake.links.at(-1)!.user;
      fake.connect(user, "gmail");
      set(user);
    }
    // The company has a Gmail too, which no routine may reach.
    for (const user of new Set(fake.sessions.values())) if (user !== anasUser && user !== biasUser) fake.connect(user, "gmail");
    writeFileSync(gate, "");
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); await fake?.close(); rmSync(dir, { recursive: true, force: true }); });

  it("reads each author's own Gmail and nobody else's, before and after a restart", async () => {
    const hers = await make(ana, (await dmzBot(ana)).id, "Ana's mail", { checks: ["mail"] });
    const his = await make(bia, (await dmzBot(bia)).id, "Bia's mail", { checks: ["mail"] });
    const reads = async () => {
      const from = fake.toolCalls.length;
      await ended(ana, await runNow(ana, hers));
      expect(usersSince(from), "Ana's routine").toEqual(new Set([anasUser]));
      const second = fake.toolCalls.length;
      await ended(bia, await runNow(bia, his));
      expect(usersSince(second), "Bia's routine").toEqual(new Set([biasUser]));
    };
    await reads();
    await server.restart();
    await reads();
  }, 180_000);

  it("reads nothing of the author's once she loses connections.own, and reads her account again when it is back, with nothing connected again", async () => {
    const PERMISSIONS = ["bots.manage", "bots.create", "connections.own", "routines.create"] as const;
    const cleo = server.cookieFor(PERMISSIONS);
    await dmzBot(cleo);
    await ok(cleo, "POST", "/api/team/my-connections/apps/gmail/connect");
    const cleosUser = fake.links.at(-1)!.user;
    fake.connect(cleosUser, "gmail");
    const owner = server.ownerCookie();
    const holds = async (permissions: readonly string[]) => {
      const id = server.profileOf(cleo);
      const listed = (await ok(owner, "GET", "/api/identity/profiles")).profiles as { id: string; name: string; updatedAt: number }[];
      const profile = listed.find((one) => one.id === id)!;
      await ok(owner, "PATCH", `/api/identity/profiles/${id}`, { name: profile.name, requiresCode: false, permissions, updatedAt: profile.updatedAt });
    };
    const id = await make(cleo, (await dmzBot(cleo)).id, "Cleo's mail", { checks: ["mail"] });
    const read = async () => {
      const from = fake.toolCalls.length;
      await ended(cleo, await runNow(cleo, id));
      return usersSince(from);
    };
    expect(await read(), "with the permission").toEqual(new Set([cleosUser]));
    await holds(["bots.manage", "bots.create", "routines.create"]);
    expect(await read(), "without it, no account of hers is read, nor anyone's").toEqual(new Set());
    await holds(PERMISSIONS);
    expect(await read(), "with it back").toEqual(new Set([cleosUser]));
  }, 240_000);

  it("is not run by someone who only sees its summary, so nothing of the author's is read", async () => {
    const office = ((await ok(server.ownerCookie(), "POST", "/api/bots", withOnly({ name: "Office", visibility: "everyone" }, "teamwork"))) as { bot: Bot }).bot;
    expect((await server.answer("PUT", `/api/bots/${office.id}/access`, server.ownerCookie(), {}, { everyone: "chat", people: {} })).status).toBe(200);
    const id = await make(ana, office.id, "Shared mail", { checks: ["mail"] });
    const from = fake.toolCalls.length;
    // She sees only its summary, so she would have to take it over first (Q897).
    expect((await server.answer("POST", `/api/routines/${id}/run`, bia, {}, {})).status).toBe(403);
    expect(((await ok(ana, "GET", "/api/routines")).runs as Array<Run & { routineId: string }>).filter((run) => run.routineId === id)).toEqual([]);
    expect(fake.toolCalls.length, "nothing read, in anyone's account").toBe(from);
  }, 120_000);

  it("serves work its turn handed on, and still does after a restart in the middle of it", async () => {
    // Two bots of hers alone: her DmzBot does not hand work on from a routine, and a bot of the place is no chat of hers.
    const mine = async (name: string) => ((await ok(ana, "POST", "/api/bots", withOnly({ name }, "teamwork"))) as { bot: Bot }).bot;
    const source = await mine("Desk"), peer = await mine("Helper");
    const id = await make(ana, source.id, "Delegating");
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    await runNow(ana, id);
    await vi.waitFor(() => expect(Object.keys(mounted() ?? { none: 1 }).join(), "its own turn has her apps").toContain("own_apps"), { timeout: 40_000 });
    const token = mounted()!.agents!.env.DMZ_COMMS_TOKEN!;
    const url = mounted()!.agents!.env.DMZ_HARNESS_URL!;
    rmSync(server.dumpPath, { force: true });
    const handed = await fetch(`${url}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ botIds: [peer.id], message: "Produce the fixture report." }) });
    expect(handed.status, JSON.stringify(await handed.clone().json().catch(() => null))).toBeLessThan(300);
    await vi.waitFor(() => expect(existsSync(server.dumpPath)).toBe(true), { timeout: 40_000 });
    await vi.waitFor(() => expect(mounted()?.own_apps, "the helper's turn has her apps").toBeDefined(), { timeout: 40_000 });

    // The server restarts with that work in flight; the turn it runs again is still hers.
    rmSync(server.dumpPath, { force: true });
    await server.restart();
    await vi.waitFor(() => expect(mounted()?.own_apps, "after the restart").toBeDefined(), { timeout: 60_000 });
    writeFileSync(gate, "");
  }, 240_000);

  it("hands work from her DmzBot's routine to a bot she may chat with, in a chat private to her, and not to one she only views", async () => {
    const owner = server.ownerCookie();
    const shared = async (name: string, level: "chat" | "view") => {
      const bot = ((await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone" }, "teamwork"))) as { bot: Bot }).bot;
      expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: level, people: {} })).status).toBe(200);
      return bot;
    };
    const desk = await shared("Front desk", "chat"), archive = await shared("Archive", "view");
    // A bot that is not hers serves her accounts only once she has said so.
    await ok(ana, "PUT", `/api/team/my-connections/bots/${desk.id}`, { allowed: true });
    const id = await make(ana, (await dmzBot(ana)).id, "Hand it on");
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    await runNow(ana, id);
    await vi.waitFor(() => {
      const dump = (() => { try { return JSON.parse(readFileSync(server.dumpPath, "utf8")) as { prompt?: unknown }; } catch { return {}; } })();
      expect(JSON.stringify(dump.prompt ?? ""), "this routine's own turn").toContain("Work on Hand it on.");
    }, { timeout: 40_000 });
    const { DMZ_COMMS_TOKEN: token, DMZ_HARNESS_URL: url } = mounted()!.agents!.env as Record<string, string>;
    const hand = (bot: Bot) => fetch(`${url}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ botIds: [bot.id], message: "Produce the fixture report." }) });
    expect((await hand(archive)).status, "a bot she can only view").toBeGreaterThanOrEqual(400);
    rmSync(server.dumpPath, { force: true });
    const handed = await hand(desk);
    expect(handed.status, JSON.stringify(await handed.clone().json().catch(() => null))).toBeLessThan(300);
    await vi.waitFor(() => expect(Object.keys(mounted() ?? { none: 1 }).join(), "the work runs on her accounts").toContain("own_apps"), { timeout: 40_000 });

    rmSync(server.dumpPath, { force: true });
    await server.restart();
    await vi.waitFor(() => expect(Object.keys(mounted() ?? { none: 1 }).join(), "after the restart").toContain("own_apps"), { timeout: 60_000 });
    writeFileSync(gate, "");
  }, 240_000);
});
