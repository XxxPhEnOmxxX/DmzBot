// Who edits a bot without managing connections closes its apps and MCP servers, and does not open them (2026-12-28-04, d):
// by the bot's route and by the Studio. A person's own DmzBot is out of the rule, not of its floor.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withAppOff } from "../../shared/connector-scopes.ts";
import { EMAIL_SLUG } from "../../shared/email.ts";
import { appLimits } from "../../src/lib/bot-app-access.ts";
import { startFakeConnectedApps, type FakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, apps: FakeConnectedApps, root: string, ana: string, manager: string, keeper: string;
const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body);
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path} ${JSON.stringify(body)}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const set = (who: string, id: string, patch: Any) => call(who, "PATCH", `/api/bots/${id}`, patch);
const saved = async (id: string) => ((await ok(root, "GET", "/api/bots")).bots as Any[]).find((bot) => bot.id === id)!;
const hers = async () => {
  const { bot } = await ok(ana, "POST", "/api/bots", { name: "Dela" });
  await ok(root, "PUT", `/api/bots/${bot.id}/access`, { everyone: "chat", people: {} });
  return bot.id as string;
};

beforeAll(async () => {
  apps = await startFakeConnectedApps();
  apps.connected.slack = apps.connected.notion = true;
  server = await startIdentityServer({ ...apps.env }, { mcpServers: Object.fromEntries(["um", "dois"].map((name) => [name, { command: process.execPath, args: ["--version"], enabled: true }])) });
  root = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  manager = server.cookieFor(["bots.manage"]);
  keeper = server.cookieFor(["bots.manage", "connectors.manage"]);
}, 180_000);
afterAll(async () => { await server?.stop(); await apps?.close(); });

/** From a bot nobody limited: what closes it, something closer still, and what would open it again. */
const FIELDS: Record<string, { close: Any; closer?: Any; opens: Any[] }> = {
  composio: { close: { composio: false }, opens: [{ composio: true }] },
  connectorTools: { close: { connectorTools: { slack: { tools: ["SLACK_A", "SLACK_B"] } } }, closer: { connectorTools: { slack: { tools: ["SLACK_A"] } } }, opens: [{ connectorTools: null }, { connectorTools: { slack: { tools: "*" } } }] },
  connectorScopes: {
    close: { connectorScopes: { apps: { slack: "read", notion: "write" }, accounts: { slack: ["ca_1"] } } }, closer: { connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_1"] } } },
    opens: [{ connectorScopes: null }, { connectorScopes: { apps: { slack: "write" }, accounts: { slack: ["ca_1"] } } }, { connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_1", "ca_2"] } } }, { connectorScopes: { apps: { slack: "read" } } }],
  },
  mcpServers: { close: { mcpServers: ["um", "dois"] }, closer: { mcpServers: ["um"] }, opens: [{ mcpServers: null }, { mcpServers: ["um", "dois"] }] },
};

describe("without connectors.manage", () => {
  it.each(Object.entries(FIELDS))("%s is closed by the owner and by who manages the bot, and opened by neither", async (field, { close, closer, opens }) => {
    for (const who of [ana, manager]) {
      const id = await hers();
      expect((await set(who, id, close)).status, "closes").toBe(200);
      if (closer) expect((await set(who, id, closer)).status, "closer").toBe(200);
      const held = (await saved(id))[field];
      for (const open of opens) {
        expect(await set(who, id, open), JSON.stringify(open)).toMatchObject({ status: 403, body: { errorKey: "serverError.bot.connectionsClosed", errorParams: { field } } });
        expect((await saved(id))[field]).toEqual(held);
      }
      // Saving it as it is, or something else, asks for nothing.
      expect((await set(who, id, { [field]: held, title: "Outra coisa" })).status).toBe(200);
      for (const open of opens) expect((await set(keeper, id, open)).status, `who manages connections: ${JSON.stringify(open)}`).toBe(200);
    }
  }, 90_000);

  it("an app the bot never had is refused for the permission, before anyone is asked for its accounts", async () => {
    const id = await hers();
    await ok(ana, "PATCH", `/api/bots/${id}`, { connectorScopes: { apps: { slack: "read" } } });
    expect(await set(ana, id, { connectorScopes: { apps: { slack: "read", notion: "read" } } })).toMatchObject({ status: 403, body: { errorKey: "serverError.bot.connectionsClosed" } });
  });

  it("an app's tools are not given back whole through its levels", async () => {
    const id = await hers();
    await ok(ana, "PATCH", `/api/bots/${id}`, { connectorTools: { slack: { tools: ["SLACK_A"] } } });
    expect((await set(ana, id, { connectorScopes: { apps: { slack: "read", notion: "read" } } })).status).toBe(403);
    expect((await saved(id)).connectorTools).toEqual({ slack: { tools: ["SLACK_A"] } });
  });
});

const PERSONS = { gmail: "write", googlecalendar: "write", outlook: "write" };
it("a first limit made of the bot's own answer, as the Tools node makes it, takes nothing from the apps each person connects, whose names are not told", async () => {
  const id = await hers(), whole = () => ok(ana, "GET", `/api/bots/${id}/resources`), read = async () => (await whole()).apps as Any[];
  for (const name of ["slack", "notion"]) await ok(root, "PUT", `/api/resource-grants/app/${name}`, { scope: "bots", bots: [id] });
  const before = await read();
  expect(before.map(({ slug, on, level }) => [slug, on, level]).sort()).toEqual([["notion", true, "write"], ["slack", true, "write"]]);
  expect(await whole(), "who edits the bot is told only the company's apps").not.toHaveProperty("personApps");
  expect((await call(ana, "GET", "/api/connectors/connected")).status, "the company's list is not theirs").toBe(403);
  await ok(ana, "PATCH", `/api/bots/${id}`, { connectorScopes: appLimits({}, [...before.map(({ slug }) => slug as string), EMAIL_SLUG], "slack", { level: "read" }), keepPersonApps: true });
  expect((await read()).map(({ slug, on, level }) => [slug, on, level]).sort()).toEqual([["notion", true, "write"], ["slack", true, "read"]]);
  expect((await saved(id)).connectorScopes.apps).toEqual({ email: "write", notion: "write", slack: "read", ...PERSONS });
  // The same list as the Studio's own operation makes.
  const other = await hers(), operations = [{ op: "set_bot_app", bot: other, app: "email", blocked: true }];
  await ok(root, "POST", "/api/studio/apply", { operations, mark: (await ok(root, "POST", "/api/studio/preview", { operations })).mark });
  expect((await saved(other)).connectorScopes.apps).toEqual({ notion: "write", slack: "write", ...PERSONS });
  expect((await ok(root, "GET", "/api/connectors/connected")).personApps, "who manages connections is told").toEqual(Object.keys(PERSONS));
});

it("the server leaves out of the first list what was turned off or what the tools list leaves out, and adds nothing to a later one", async () => {
  const scopes = async (id: string) => (await saved(id)).connectorScopes;
  const off = await hers();
  await ok(ana, "PATCH", `/api/bots/${off}`, { connectorScopes: withAppOff(undefined, ["gmail", "slack"], "gmail"), keepPersonApps: true });
  expect((await scopes(off)).apps).toEqual({ slack: "write", googlecalendar: "write", outlook: "write" });
  expect((await scopes(off)).off).toHaveProperty("gmail");
  await ok(ana, "PATCH", `/api/bots/${off}`, { connectorScopes: { apps: { slack: "read" } }, keepPersonApps: true });
  expect((await scopes(off)).apps, "there was a list already").toEqual({ slack: "read" });
  const tools = await hers();
  await ok(ana, "PATCH", `/api/bots/${tools}`, { connectorTools: { slack: { tools: "*" } } });
  await ok(ana, "PATCH", `/api/bots/${tools}`, { connectorScopes: { apps: { slack: "read" } }, keepPersonApps: true });
  expect((await scopes(tools)).apps, "what the tools list leaves out stays out").toEqual({ slack: "read" });
  const plain = await hers();
  await ok(ana, "PATCH", `/api/bots/${plain}`, { connectorScopes: { apps: { slack: "read" } } });
  expect((await scopes(plain)).apps, "a list nobody asked to complete is saved as sent").toEqual({ slack: "read" });
  // Saved without them it would take those apps from the bot, and nobody would be told.
  expect(await set(ana, plain, { keepPersonApps: "gmail" })).toMatchObject({ status: 400, body: { errorKey: "serverError.identity.invalid" } });
});

describe("in the Studio, without connectors.manage", () => {
  const change = async (who: string, operation: Any) => {
    const operations = [operation], seen = await ok(who, "POST", "/api/studio/preview", { operations });
    return call(who, "POST", "/api/studio/apply", { operations, mark: seen.mark });
  };
  it.each([["app", "slack", "set_bot_app", "app"], ["mcp", "um", "set_bot_servers", "server"]])("the author takes back leaving out one %s just now, and nobody turns it on otherwise", async (family, name, op, key) => {
    const id = await hers();
    await ok(root, "PUT", `/api/resource-grants/${family}/${name}`, { scope: "bots", bots: [id] });
    const can = async (who: string) => ((await ok(who, "GET", "/api/studio")).items as Any[]).find((item) => item.holder === `bot:${id}` && item.family === family && item.name === name)!.can.find((one: Any) => one.op === op);
    expect(await can(ana)).toEqual({ op, allowed: true });

    const out = await change(ana, { op, bot: id, [key]: name, blocked: true });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    await ok(ana, "POST", `/api/studio/changes/${out.body.change}/undo`, {});
    expect(await can(ana)).toEqual({ op, allowed: true });

    expect((await change(ana, { op, bot: id, [key]: name, blocked: true })).status).toBe(200);
    expect(await can(ana)).toEqual({ op, allowed: false, reason: "connectors.manage" });
    expect(await can(keeper)).toEqual({ op, allowed: true });
    const again = await call(ana, "POST", "/api/studio/preview", { operations: [{ op, bot: id, [key]: name, blocked: false }] });
    const applied = again.status === 200 ? await change(ana, { op, bot: id, [key]: name, blocked: false }) : again;
    expect(applied.status, JSON.stringify(applied.body)).toBe(403);
    expect(await can(ana)).toMatchObject({ allowed: false });
    expect((await change(keeper, { op, bot: id, [key]: name, blocked: false })).status).toBe(200);
  }, 60_000);

  it.each([["set_bot_app", "app", "slack", "notion"], ["set_bot_servers", "server", "um", "dois"]])("%s: the author's undo gives back what they took out in that act alone", async (op, key, mine, others) => {
    const id = await hers(), out = (name: string) => ({ op, bot: id, [key]: name, blocked: true });
    for (const name of [mine, others]) await ok(root, "PUT", `/api/resource-grants/${key === "app" ? "app" : "mcp"}/${name}`, { scope: "bots", bots: [id] });
    const on = async () => { const { apps: listed, mcp } = await ok(root, "GET", `/api/bots/${id}/resources`); return (key === "app" ? listed.map((one: Any) => [one.slug, one.on]) : mcp.map((one: Any) => [one.name, one.on])).filter(([name]: [string]) => name === mine || name === others).sort(); };
    const is = (state: Record<string, boolean>) => Object.entries(state).sort();
    const undo = (who: string, change: unknown) => call(who, "POST", `/api/studio/changes/${String(change)}/undo`, {});

    // Somebody else's, taken out before hers.
    const theirs = await change(keeper, out(others));
    expect(theirs.status, JSON.stringify(theirs.body)).toBe(200);
    expect((await undo(ana, theirs.body.change)).status, "not hers to undo").toBe(404);
    const first = await change(ana, out(mine));
    expect((await undo(ana, first.body.change)).status).toBe(200);
    expect(await on(), "only hers came back").toEqual(is({ [mine]: true, [others]: false }));

    // And taken out after hers: the bot is no longer as she left it.
    expect((await change(keeper, { ...out(others), blocked: false })).status).toBe(200);
    const second = await change(ana, out(mine));
    expect((await change(keeper, out(others))).status).toBe(200);
    expect(await undo(ana, second.body.change)).toMatchObject({ status: 409, body: { code: "stale" } });
    expect(await on(), "nothing came back").toEqual(is({ [mine]: false, [others]: false }));
  }, 60_000);
});

// The one exception (the user, 2026-12-28): the point to change is `ownDmzBot` in server/host/bot-floor.ts.
describe("a person's own DmzBot", () => {
  const own = async (who: string) => ((await ok(who, "GET", "/api/bots")).bots as Any[]).find((bot) => bot.defaultBot)!.id as string;

  it("is switched off and on again by its person", async () => {
    const id = await own(ana);
    for (const { close, closer, opens } of Object.values(FIELDS)) for (const patch of [close, ...(closer ? [closer] : []), opens[0]!]) {
      const answer = await set(ana, id, patch);
      expect(answer.status, `${JSON.stringify(patch)}: ${JSON.stringify(answer.body).slice(0, 200)}`).toBe(200);
    }
  });

  it("keeps closed what the administrator's default closed", async () => {
    await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: { mcpServers: ["um"], composio: false } } });
    const late = server.cookieFor(["bots.create"]), id = await own(late);
    expect((await set(late, id, { mcpServers: [] })).status).toBe(200);
    expect((await set(late, id, { mcpServers: ["um"] })).status, "back to the default").toBe(200);
    for (const patch of [{ mcpServers: null }, { mcpServers: ["um", "dois"] }, { composio: true }]) {
      expect(await set(late, id, patch), JSON.stringify(patch)).toMatchObject({ status: 403, body: { errorKey: "serverError.bot.managerLimit" } });
    }
  });
});
