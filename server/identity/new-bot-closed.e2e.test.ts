// What a new bot starts with, told to who may make one before they do, and what they may ask for less of (2026-12-28-04):
// its apps and MCP servers included. The answer and the bot come from the same limits.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startFakeConnectedApps, type FakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, apps: FakeConnectedApps, root: string, member: string, manager: string, keeper: string;
const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body);
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path} ${JSON.stringify(body)}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const make = (who: string, settings: Any, more: Any = {}) => call(who, "POST", "/api/bots", { name: "Novo", settings, ...more });
const saved = async (id: string) => ((await ok(root, "GET", "/api/bots")).bots as Any[]).find((bot) => bot.id === id)!;
const defaults = (profile: Any) => ok(root, "PATCH", "/api/config", { newBotDefaults: { profile } });
/** The engine a bot of theirs starts on, as the bot itself says. */
const made = async () => {
  const { bot } = (await make(member, {})).body as Any;
  return { engine: ((await ok(root, "GET", "/api/instances")).instances as Any[]).find((one) => one.instanceId === bot.modelSelection.instanceId)?.driverKind as string };
};
const count = async () => ((await ok(root, "GET", "/api/bots")).bots as Any[]).length;

beforeAll(async () => {
  apps = await startFakeConnectedApps();
  apps.connected.slack = apps.connected.notion = true;
  apps.accounts.slack = [{ id: "ca_time", alias: "Time", status: "ACTIVE" }] as never;
  server = await startIdentityServer({ ...apps.env }, { mcpServers: Object.fromEntries(["um", "dois", "guardado"].map((name) => [name, { command: process.execPath, args: ["--version"], env: { CHAVE: "segredo-do-servidor" }, enabled: true, ...(name === "guardado" ? { bot: "outro-bot" } : {}) }])) });
  root = server.ownerCookie();
  member = server.cookieFor(["bots.create"]);
  manager = server.cookieFor(["bots.create", "bots.manage"]);
  keeper = server.cookieFor(["bots.create", "bots.manage", "connectors.manage"]);
}, 180_000);
afterAll(async () => { await server?.stop(); await apps?.close(); });

it("a bot is made with its apps already closed, level and accounts included", async () => {
  await defaults({});
  const connectorScopes = { apps: { slack: "read" }, accounts: { slack: ["ca_time"] } };
  for (const who of [member, manager, keeper]) {
    const made = await make(who, { connectorScopes });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await saved((made.body as Any).bot.id)).connectorScopes).toMatchObject(connectorScopes);
  }
  expect((await make(member, { connectorScopes: { apps: { slack: "tudo" } } })).status).toBe(400);
});

it("no more than the administrator's default, whoever does not manage connections", async () => {
  await defaults({ connectorScopes: { apps: { slack: "read", notion: "write" } }, mcpServers: ["um"] });
  for (const who of [member, manager]) {
    const before = await count();
    for (const more of [{ connectorScopes: { apps: { slack: "write" } } }, { mcpServers: ["um", "dois"] }]) {
      expect(await make(who, more, { useDefaults: false }), JSON.stringify(more)).toMatchObject({ status: 403, body: { errorKey: "serverError.bot.moreThanDefault", errorParams: { field: Object.keys(more)[0] } } });
    }
    expect(await count()).toBe(before);
    const less = await make(who, { connectorScopes: { apps: { notion: "read" } }, mcpServers: [] }, { useDefaults: false });
    expect(less.status, JSON.stringify(less.body)).toBe(201);
    expect(await saved((less.body as Any).bot.id)).toMatchObject({ connectorScopes: { apps: { notion: "read" } }, mcpServers: [] });
    // Setting the default aside is not a way to open what they could not open afterwards.
    const silent = await make(who, {}, { useDefaults: false });
    expect(await saved((silent.body as Any).bot.id)).toMatchObject({ connectorScopes: { apps: { slack: "read", notion: "write" } }, mcpServers: ["um"] });
  }
  // Who manages connections makes it with the apps they choose.
  const chosen = { connectorScopes: { apps: { slack: "write", notion: "write" } }, mcpServers: ["um", "dois"] };
  expect(await saved(((await make(keeper, chosen)).body as Any).bot.id)).toMatchObject(chosen);
  const open = await make(keeper, {}, { useDefaults: false });
  for (const field of ["connectorScopes", "mcpServers"]) expect(await saved((open.body as Any).bot.id)).not.toHaveProperty(field);
});

it("tells who may make a bot what it would start with, and the bot starts so", async () => {
  await defaults({ approvalMode: "ask", browser: false, connectorScopes: { apps: { slack: "read" } }, mcpServers: ["um"], alwaysAllow: ["Read"], cwd: "/", soul: "Do administrador." });
  // Of what the company has, only what is released to every bot is named to who does not manage connections.
  await ok(root, "PUT", "/api/resource-grants/app/slack", { scope: "all" });
  await ok(root, "PUT", "/api/resource-grants/mcp/um", { scope: "all" });
  const told = await ok(member, "GET", "/api/new-bot");
  expect(told).toEqual({
    limits: { approvalMode: "ask", browser: false, connectorScopes: { apps: { slack: "read" } }, mcpServers: ["um"] },
    closedOnly: expect.arrayContaining(["approvalMode", "toolScope", "composio", "connectorTools", "connectorScopes", "mcpServers"]),
    apps: [{ slug: "slack", released: true, on: true, level: "read", everyAccount: true, accounts: [{ id: "ca_time", name: "Time" }] }],
    mcp: [{ name: "um", enabled: true, on: true, released: true }],
    // Names alone: a first list of the bot's apps takes away what it leaves out, and these are each person's to connect.
    personApps: ["gmail", "googlecalendar", "outlook"],
    engine: (await made()).engine,
  });
  expect(told.engine).toEqual(expect.any(String));
  expect(JSON.stringify(told)).not.toMatch(/segredo|administrador|--version|notion|dois|guardado/);
  // Nothing they are not told of their own bot already.
  const own = ((await ok(member, "GET", "/api/bots")).bots as Any[]).find((bot) => bot.defaultBot)!, seen = await ok(member, "GET", `/api/bots/${own.id}/resources`);
  expect(seen.apps.map((one: Any) => one.slug)).toEqual(expect.arrayContaining(told.apps.map((one: Any) => one.slug)));
  expect(seen.mcp.map((one: Any) => one.name)).toEqual(expect.arrayContaining(told.mcp.map((one: Any) => one.name)));
  const { bot } = (await make(member, {})).body as Any;
  expect(await saved(bot.id)).toMatchObject(told.limits);

  expect((await ok(manager, "GET", "/api/new-bot")).closedOnly.sort()).toEqual(["composio", "connectorScopes", "connectorTools", "mcpServers"]);
  const whole = await ok(keeper, "GET", "/api/new-bot");
  expect(whole).toMatchObject({ closedOnly: [], apps: expect.arrayContaining([{ slug: "notion", released: false, on: false }]) });
  expect(whole.mcp.map(({ name, released }: Any) => [name, released]), "a server another bot keeps is of nobody else").toEqual([["um", true], ["dois", false]]);
  expect((await call(server.cookieFor([]), "GET", "/api/new-bot")).status).toBe(403);
});

it("whoever only makes bots gives less in one request, their own Gmail kept, and cannot give it back", async () => {
  await defaults({});
  const { personApps } = await ok(member, "GET", "/api/new-bot");
  const connectorScopes = { apps: { ...Object.fromEntries((personApps as string[]).map((slug) => [slug, "write"])), gmail: "read", email: "write" } };
  const answer = await make(member, { approvalMode: "auto", computer: "off", connectorScopes, mcpServers: [] });
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  const { id } = (answer.body as Any).bot;
  expect(await saved(id)).toMatchObject({ approvalMode: "auto", computer: "off", connectorScopes, mcpServers: [] });
  for (const more of [{ approvalMode: "full" }, { computer: "browser" }, { connectorScopes: { apps: { ...connectorScopes.apps, gmail: "write" } } }, { mcpServers: null }]) {
    expect((await call(member, "PATCH", `/api/bots/${id}`, more)).status, JSON.stringify(more)).toBe(403);
  }
});

it("a group's own start counts, for who may put a bot there", async () => {
  await defaults({ approvalMode: "auto" });
  const { unit } = await ok(root, "POST", "/api/org/units", { name: "Vendas" });
  await ok(root, "PUT", `/api/org/units/${unit.id}/people/${(await ok(server.cookieFor([]), "GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  await ok(root, "PUT", `/api/org/units/${unit.id}/defaults`, { approvalMode: "ask", capabilityProfile: "support" });
  await ok(root, "PUT", "/api/resource-grants/mcp/dois", { scope: "bots", bots: [], groups: [unit.id] });
  await ok(root, "PUT", `/api/org/units/${unit.id}/people/${(await ok(manager, "GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  const there = await ok(manager, "GET", `/api/new-bot?unitId=${unit.id}`);
  expect(there.limits).toMatchObject({ approvalMode: "ask", capabilityProfile: "support" });
  expect(there.mcp.map((one: Any) => one.name), "released to that group").toEqual(["um", "dois"]);
  expect((await ok(manager, "GET", "/api/new-bot")).mcp.map((one: Any) => one.name)).toEqual(["um"]);
  expect((await ok(member, "GET", "/api/new-bot")).limits).toEqual({ approvalMode: "auto" });
  const [read, made] = [await call(member, "GET", `/api/new-bot?unitId=${unit.id}`), await make(member, {}, { unitId: unit.id })];
  expect([read.status, made.status], "no reading where they could not make one").toEqual([403, 403]);
});
