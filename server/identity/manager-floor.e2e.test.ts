// What who manages closes on a bot is a floor its owner does not undo (2026-12-28-04), on the real server.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, owner: string, ana: string, beto: string, reader: string, manager: string, keys: Record<string, string>;
const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body);
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path} ${JSON.stringify(body)}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const saved = (id: string) => (JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Any[]).find((bot) => bot.id === id)!;
const seen = async (who: string, id: string) => ((await ok(who, "GET", "/api/bots")).bots as Any[]).find((bot) => bot.id === id)!;
let count = 0;
/** One of Ana's own bots, which everyone may talk to. */
const hers = async (whose = ana) => {
  const { bot } = await ok(whose, "POST", "/api/bots", { name: `Dela ${++count}` });
  await ok(manager, "PUT", `/api/bots/${bot.id}/access`, { everyone: "chat", people: {} });
  return bot.id as string;
};
const set = (who: string, id: string, patch: Any) => call(who, "PATCH", `/api/bots/${id}`, patch);

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  // With connectors.manage the apps are hers to widen too, so what stops her there is the floor alone.
  ana = server.cookieFor(["bots.create", "connectors.manage"]);
  beto = server.cookieFor(["bots.create"]);
  reader = server.cookieFor(["audit.view"]);
  manager = server.cookieFor(["bots.manage", "bots.create", "audit.view", "connectors.manage"]);
  const made = async (who: string) => (await ok(who, "POST", "/api/bots", { name: "Chave" })).bot.createdBy as string;
  keys = { ana: await made(ana), beto: await made(beto) };
}, 180_000);
afterAll(async () => { await server?.stop(); });

/** What the manager closes, something closer still, and something past it. An on-and-off field has nothing closer. */
const FIELDS: Record<string, { floor: Any; less?: Any; past: Any; open: Any }> = {
  ...Object.fromEntries(["composio", "browser", "memoryEnabled", "memoryUpkeep", "memoryLearnAboutMe", "voiceNotes", "helperModel"].map((field) =>
    [field, { floor: { [field]: false }, past: { [field]: true }, open: { [field]: true } }])),
  toolsOff: { floor: { toolsOff: ["web"] }, less: { toolsOff: ["web", "voice"] }, past: { toolsOff: [] }, open: { toolsOff: [] } },
  toolsOn: { floor: { capabilityProfile: "support", toolsOn: ["voice"] }, less: { toolsOn: [] }, past: { toolsOn: ["voice", "data"] }, open: { toolsOn: ["voice", "data"] } },
  connectorTools: { floor: { connectorTools: { gmail: { tools: ["GMAIL_A", "GMAIL_B"] } } }, less: { connectorTools: { gmail: { tools: ["GMAIL_A"] } } }, past: { connectorTools: null }, open: { connectorTools: null } },
  connectorScopes: { floor: { connectorScopes: { apps: { gmail: "read", slack: "write" } } }, less: { connectorScopes: { apps: { gmail: "read" } } }, past: { connectorScopes: { apps: { gmail: "write", slack: "write" }, accounts: { slack: ["ca_1"] } } }, open: { connectorScopes: null } },
  mcpServers: { floor: { mcpServers: ["one", "two"] }, less: { mcpServers: ["one"] }, past: { mcpServers: null }, open: { mcpServers: null } },
};

describe("a limit of who manages, field by field", () => {
  it.each(Object.entries(FIELDS))("%s: closer and back is the owner's, past it is not, until who manages opens it", async (field, { floor, less, past, open }) => {
    const id = await hers();
    expect((await set(manager, id, floor)).status).toBe(200);
    if (less) expect((await set(ana, id, less)).status, "closer").toBe(200);
    expect((await set(ana, id, { [field]: floor[field] })).status, "back to the floor").toBe(200);
    const held = structuredClone(saved(id)[field]);
    const refused = await set(ana, id, past);
    expect(refused.status, "past it").toBe(403);
    expect(JSON.stringify(refused.body)).toContain(field);
    expect(saved(id)[field]).toEqual(held);
    expect((await set(manager, id, open)).status, "who manages opens it").toBe(200);
    if (less) expect((await set(ana, id, less)).status).toBe(200);
    expect((await set(ana, id, past)).status, "open now").toBe(200);

    const lines = ((await ok(manager, "GET", "/api/admin-activity?what=bot&limit=200")).entries as Any[]).filter((row) => row.target?.id === id && row.changed?.includes("managerLimits"));
    expect(lines.length, "put and moved back").toBe(2);
    expect(lines[1]!.after.managerLimits).toMatchObject(floor);
    expect(lines[0]!.before.managerLimits).toMatchObject(floor);
  }, 60_000);
});

it("an app's tools are not given back whole through its levels", async () => {
  const id = await hers();
  await ok(manager, "PATCH", `/api/bots/${id}`, { connectorTools: { gmail: { tools: ["GMAIL_A"] } } });
  expect((await set(ana, id, { connectorScopes: { apps: { gmail: "write", slack: "write" } } })).status).toBe(403);
  expect(saved(id).connectorTools).toEqual({ gmail: { tools: ["GMAIL_A"] } });
});

it("what the owner closed is the owner's to open, though they manage every bot", async () => {
  const id = await hers();
  await ok(ana, "PATCH", `/api/bots/${id}`, { browser: false });
  await ok(ana, "PATCH", `/api/bots/${id}`, { browser: true });
  const { bot } = await ok(manager, "POST", "/api/bots", { name: "Do gerente" });
  await ok(manager, "PATCH", `/api/bots/${bot.id}`, { browser: false });
  expect(saved(bot.id)).not.toHaveProperty("managerLimits");
});

it("goes with the bot to its next owner, and holds whoever only edits it", async () => {
  const id = await hers();
  await ok(manager, "PATCH", `/api/bots/${id}`, { mcpServers: ["one"], browser: false });
  await ok(manager, "PUT", `/api/bots/${id}/access`, { everyone: "chat", people: { [keys.beto!]: "edit" } });
  expect((await set(beto, id, { mcpServers: null })).status).toBe(403);
  await ok(manager, "PUT", `/api/bots/${id}/reports-to`, { person: keys.beto });
  expect((await set(beto, id, { browser: true })).status).toBe(403);
  expect(saved(id).managerLimits).toEqual({ mcpServers: ["one"], browser: false });
});

it("is read by who edits the bot and nobody else", async () => {
  const id = await hers();
  await ok(manager, "PATCH", `/api/bots/${id}`, { mcpServers: ["marca-do-piso"] });
  expect((await seen(ana, id)).managerLimits).toEqual({ mcpServers: ["marca-do-piso"] });
  for (const who of [beto, reader]) {
    expect(await seen(who, id)).toMatchObject({ id });
    for (const path of ["/api/bots", ...(who === reader ? ["/api/admin-activity?what=all&limit=200"] : [])]) expect(JSON.stringify(await ok(who, "GET", path)), path).not.toContain("marca-do-piso");
  }
  expect((await set(ana, id, { managerLimits: {} })).status).toBe(403);
});

it("travels in the backup of who manages, comes back with it, and in nobody else's", async () => {
  const exporter = server.cookieFor(["server.manage", "bots.create"]), id = await hers(exporter);
  await ok(manager, "PATCH", `/api/bots/${id}`, { mcpServers: ["marca-no-arquivo"], browser: false });
  // A file carries the bots its reader has a conversation with.
  await ok(owner, "POST", `/api/bots/${id}/tasks`, { title: "Do dono do servidor" });
  const hersOnly = await ok(exporter, "POST", "/api/teams/export", { format: "backup" });
  expect(hersOnly.bots.find((bot: Any) => bot.key === id)).toBeDefined();
  expect(JSON.stringify(hersOnly)).not.toContain("marca-no-arquivo");
  const file = await ok(owner, "POST", "/api/teams/export", { format: "backup" });
  const one = file.bots.find((bot: Any) => bot.key === id);
  expect(one.managerLimits).toEqual({ mcpServers: ["marca-no-arquivo"], browser: false });
  const name = one.name = `Voltou ${count}`;
  await ok(owner, "POST", "/api/teams/import", { ...file, bots: [one], groups: [], units: undefined, routines: [], webhooks: [], appEvents: [] });
  const back = (await ok(owner, "GET", "/api/bots")).bots.find((bot: Any) => bot.name === name);
  expect(back.managerLimits).toEqual({ mcpServers: ["marca-no-arquivo"], browser: false });
});

it("holds in the Studio too, where who manages puts it as well", async () => {
  const id = await hers();
  for (const name of ["um", "dois"]) {
    await ok(owner, "POST", "/api/mcp/servers", { name, command: process.execPath, args: ["--version"] });
    await ok(owner, "PATCH", `/api/mcp/servers/${name}`, { enabled: true });
    await ok(owner, "PUT", `/api/resource-grants/mcp/${name}`, { scope: "bots", bots: [id], groups: [] });
  }
  const apply = async (who: string, blocked: boolean) => {
    const operations = [{ op: "set_bot_servers", bot: id, server: "um", blocked }];
    const { mark } = await ok(who, "POST", "/api/studio/preview", { operations });
    return call(who, "POST", "/api/studio/apply", { operations, mark });
  };
  expect((await apply(manager, true)).status).toBe(200);
  expect(saved(id).managerLimits.mcpServers).not.toContain("um");
  expect((await apply(ana, false)).status).toBe(403);
  expect(saved(id).mcpServers).not.toContain("um");
  expect((await apply(manager, false)).status).toBe(200);
  expect(saved(id).managerLimits.mcpServers).toContain("um");
}, 60_000);

it("a new bot starts with the floor the administrator's default took away", async () => {
  await ok(owner, "PATCH", "/api/config", { newBotDefaults: { profile: { browser: false, voiceNotes: true, mcpServers: ["one"] } } });
  const id = await hers();
  expect(saved(id).managerLimits).toEqual({ browser: false, mcpServers: ["one"] });
  expect((await set(ana, id, { browser: true })).status).toBe(403);
  const own = ((await ok(server.cookieFor(["bots.create"]), "GET", "/api/bots")).bots as Any[]).find((bot) => bot.defaultBot)!;
  expect(saved(own.id).managerLimits).toMatchObject({ browser: false });
});
