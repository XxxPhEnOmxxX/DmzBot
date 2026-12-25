// A person's own sign-in and card key for the company's MCP servers on the real server (2026-12-17-21), and the company's
// own sign-in finished only by whoever started it (2026-12-17-45): real identity cookies, a bot box that passed (faked,
// the test build's hook), a fake authorization server and fake MCP servers on loopback.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startFakeOAuth, type FakeOAuth } from "../testing/fake-oauth-server.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { releaseMcpServersIn } from "../testing/mcp-release.ts";

type Mounted = { type?: string; url?: string; headers?: Record<string, string> };
type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };

const KEY = "ana-notes-key-314159265";
let server: IdentityServer;
let oauth: FakeOAuth, crm: FakeHttpMcp, orders: FakeHttpMcp, notes: FakeHttpMcp;
let owner: string, ana: string, bia: string, admin: string, cleo: string;
const gate = join(mkdtempSync(join(tmpdir(), "dmz-own-mcp-")), "finish");

const dmzBot = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;

/** Sends a message and leaves the turn running: what its engine was handed, its tools, and `finish`. */
async function turn(cookie: string, bot: Bot) {
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { threadId: bot.threadId, text: "go on" })).status).toBeLessThan(300);
  let mounted: Record<string, Mounted & { env?: Record<string, string> }> = {};
  await expect.poll(() => {
    if (!existsSync(server.dumpPath)) return false;
    try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: typeof mounted } }).mcpConfig.mcpServers; } catch { return false; }
    return Boolean(mounted.agents);
  }, { timeout: 30_000 }).toBe(true);
  const token = mounted.agents!.env!.DMZ_COMMS_TOKEN;
  // As the engine's own tools send them: the token says which bot and conversation.
  const tool = (path: string, body: object) => server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, path.endsWith("/mcp-servers") ? body : { botId: bot.id, threadId: bot.threadId, ...body });
  const finish = async () => {
    expect((await server.answer("POST", `/api/bots/${bot.id}/interrupt`, cookie, {}, { threadId: bot.threadId })).status).toBeLessThan(300);
    writeFileSync(gate, "");
    await expect.poll(async () => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Array<Bot & { busy?: boolean }>).find((one) => one.id === bot.id)?.busy ?? false, { timeout: 30_000 }).toBe(false);
  };
  return { mounted, tool, finish };
}

/** One JSON-RPC request to a server as the engine was handed it (the broker's address, on this machine). */
async function ask(spec: Mounted, method: string, params: unknown = {}) {
  const answer = await fetch(spec.url!, {
    method: "POST", headers: { ...spec.headers, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { status: answer.status, text: await answer.text() };
}

/** The provider approves at once and sends the browser back to this server's public address. */
const approve = async (authorizationUrl: string) => new URL((await fetch(authorizationUrl, { redirect: "manual" })).headers.get("location")!);
const back = (url: URL, cookie: string) => server.answer("GET", url.pathname + url.search, cookie);

beforeAll(async () => {
  oauth = await startFakeOAuth();
  crm = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
  orders = await startFakeHttpMcp({ acceptBearer: oauth.isValid, wwwAuthenticate: oauth.challenge });
  notes = await startFakeHttpMcp({ requireHeader: { name: "authorization", value: `Bearer ${KEY}` } });
  const fakes = [oauth.prmUrl, crm.url, orders.url, notes.url].map((url) => new URL(url).port).join(",");
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/loopback-fakes-hooks.mjs", import.meta.url).href}`, DMZ_TEST_FAKE_PORTS: fakes,
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_own-mcp_0123456789abcdefABCDEFGH", DMZ_TEST_PERSONAL_BOX: "1",
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
  });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.manage", "connections.own"]);
  bia = server.cookieFor(["bots.manage", "connections.own"]);
  admin = server.cookieFor(["connectors.manage"]);
  cleo = server.cookieFor(["bots.manage", "connections.own", "connectors.manage"]);
  for (const [name, url] of [["crm", crm.url], ["orders", orders.url], ["notes", notes.url]]) {
    const added = await server.answer("POST", "/api/mcp/servers", owner, {}, { name, url, type: "http" });
    expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
    expect((await server.answer("PATCH", `/api/mcp/servers/${name}`, owner, {}, { enabled: true })).status).toBeLessThan(300);
    server.database((db) => releaseMcpServersIn(db, [name!]));
  }
  // Someone who only manages connectors makes the choice, through the server's own gate.
  for (const id of ["crm", "notes"]) {
    expect((await server.answer("PUT", "/api/team/connection-scopes", admin, {}, { kind: "mcp", id, scope: "person" })).status).toBe(200);
  }
  expect((await server.answer("PUT", "/api/team/connection-scopes", ana, {}, { kind: "mcp", id: "orders", scope: "person" })).status).toBe(403);
}, 180_000);
afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); await Promise.all([oauth?.close(), crm?.close(), orders?.close(), notes?.close()]); });

describe("on the real server", () => {
  it("finishes a person's sign-in only in their own browser, and serves it to their bot alone", async () => {
    const started = await server.answer("POST", "/api/team/my-connections/mcp/crm/sign-in", ana, {}, {});
    expect(started.status, JSON.stringify([started.body, crm.seenPaths, orders.seenPaths]) + server.output().slice(-1500)).toBe(200);
    const returned = await approve((started.body.auth as { authorizationUrl: string }).authorizationUrl);
    expect(returned.origin).toBe("https://dmz.example.test");
    expect((await back(returned, bia)).status).toBe(403);
    expect((await back(returned, admin)).status).toBe(403);
    expect((await back(returned, ana)).status).toBe(200);

    const hers = await turn(ana, await dmzBot(ana));
    expect(hers.mounted.crm, server.output().slice(-2000)).toBeDefined();
    expect(JSON.stringify(hers.mounted)).not.toMatch(/at-\d|rt-\d/);
    const before = crm.seenHeaders.length;
    expect((await ask(hers.mounted.crm!, "tools/list")).status).toBe(200);
    expect(crm.seenHeaders.length).toBeGreaterThan(before);
    await hers.finish();

    const theirs = await turn(bia, await dmzBot(bia));
    expect(theirs.mounted.crm).toBeUndefined();
    await theirs.finish();
  }, 120_000);

  it("takes the key a person typed into a card in their own chat, for them alone", async () => {
    const bot = await dmzBot(cleo);
    const asked = await turn(cleo, bot);
    const card = await asked.tool("/api/internal/request-credential", { label: "Notes key", reason: "For the notes.", delivery: "ref" });
    expect(card.status).toBe(201);
    const press = `/api/bots/${bot.id}/secret-cards/${card.body.messageId as string}/save`;
    expect((await server.answer("POST", press, cleo, {}, { threadId: bot.threadId, value: KEY })).status).toBe(200);
    await asked.finish();

    const next = await turn(cleo, bot);
    const again = await next.tool("/api/internal/request-credential", { label: "Notes key", reason: "Again.", delivery: "ref" });
    const ref = /secret-ref:[0-9a-f]{32}/u.exec(String(again.body.text))![0];
    const saved = await next.tool("/api/internal/mcp-servers", { action: "update", name: "notes", headers: { Authorization: { secretRef: ref } } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await next.finish();

    const mine = await turn(cleo, bot);
    expect(mine.mounted.notes).toBeDefined();
    expect(JSON.stringify(mine.mounted)).not.toContain(KEY);
    expect((await ask(mine.mounted.notes!, "tools/list")).status).toBe(200);
    expect(notes.seenHeaders.at(-1)!.authorization).toBe(`Bearer ${KEY}`);
    await mine.finish();

    const theirs = await turn(bia, await dmzBot(bia));
    expect(theirs.mounted.notes).toBeUndefined();
    await theirs.finish();
  }, 180_000);

  it("finishes the company's sign-in only for whoever started it, not another administrator", async () => {
    const started = await server.answer("POST", "/api/mcp/servers/orders/sign-in", owner, {}, {});
    expect(started.status, JSON.stringify([started.body, crm.seenPaths, orders.seenPaths]) + server.output().slice(-1500)).toBe(200);
    const returned = await approve((started.body.auth as { authorizationUrl: string }).authorizationUrl);
    expect((await back(returned, admin)).status).toBe(403);
    expect((await back(returned, ana)).status).toBe(403);
    expect((await back(returned, owner)).status).toBe(200);
    const listed = (await server.answer("GET", "/api/mcp/servers", owner)).body.servers as Array<{ name: string; auth?: string }>;
    expect(listed.find((one) => one.name === "orders")?.auth).toBe("signed-in");
  }, 60_000);
});
