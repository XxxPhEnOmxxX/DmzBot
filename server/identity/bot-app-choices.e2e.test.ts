// What a bot uses of the company's apps and servers, for who edits it (2026-12-28-04): on or off, how far, and in which
// accounts; and an app nobody knows the accounts of is not switched on in every one. Loopback Composio, fake engine.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startFakeConnectedApps, type FakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, apps: FakeConnectedApps, editor: string, manager: string, bot: string;
const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body);
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const patch = (who: string, body: Any) => call(who, "PATCH", `/api/bots/${bot}`, body);
const resources = (who: string) => ok(who, "GET", `/api/bots/${bot}/resources`);
const app = async (slug: string) => (await resources(editor)).apps.find((one: Any) => one.slug === slug);

beforeAll(async () => {
  apps = await startFakeConnectedApps();
  apps.connected.slack = apps.connected.notion = apps.connected.weathermap = true;
  apps.accounts.notion = [{ id: "ca_loja", alias: "Loja", status: "ACTIVE" }, { id: "ca_marca", alias: "MARCA-DE-OUTRA-CONTA", status: "ACTIVE" }] as never;
  apps.accounts.slack = [{ id: "ca_time", alias: "Time", status: "ACTIVE" }] as never;
  server = await startIdentityServer({ ...apps.env }, { mcpServers: Object.fromEntries(["um", "dois"].map((name) => [name, { command: process.execPath, args: ["--version"], enabled: true }])) });
  // Turning an app on takes managing connections (connections-only-close.e2e.test.ts).
  editor = server.cookieFor(["bots.create", "connectors.manage"]);
  manager = server.cookieFor(["bots.manage"]);
  bot = (await ok(editor, "POST", "/api/bots", { name: "Vendas" })).bot.id;
}, 150_000);
afterAll(async () => { await server?.stop(); await apps?.close(); });

it("a bot nobody limited has each app whole, in every account", async () => {
  expect(await app("notion")).toEqual({ slug: "notion", released: false, on: true, level: "write", everyAccount: true, accounts: [{ id: "ca_loja", name: "Loja" }, { id: "ca_marca", name: "MARCA-DE-OUTRA-CONTA" }] });
});

it("says the level and the accounts the bot uses, and nothing of the others", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "read" }, accounts: { notion: ["ca_loja"] } }, mcpServers: ["um"] })).status).toBe(200);
  const seen = await resources(editor);
  expect(seen.apps.find((one: Any) => one.slug === "notion")).toEqual({ slug: "notion", released: false, on: true, level: "read", accounts: [{ id: "ca_loja", name: "Loja" }] });
  expect(seen.apps.find((one: Any) => one.slug === "slack")).toEqual({ slug: "slack", released: false, on: false });
  expect(seen.mcp.map(({ name, on }: Any) => [name, on])).toEqual([["um", true], ["dois", false]]);
  expect(JSON.stringify(seen)).not.toContain("MARCA");
});

it("an account that is gone is still one the bot names, without a name", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "read" }, accounts: { notion: ["ca_sumiu"] } } })).status).toBe(200);
  expect((await app("notion")).accounts).toEqual([{ id: "ca_sumiu" }]);
});

it("answers nothing of it to who only talks to the bot", async () => {
  await ok(manager, "PUT", `/api/bots/${bot}/access`, { everyone: "chat", people: {} });
  const talker = server.cookieFor([]);
  expect((await ok(talker, "GET", "/api/bots")).bots.map((one: Any) => one.id)).toContain(bot);
  const answer = await call(talker, "GET", `/api/bots/${bot}/resources`);
  expect(answer.status).toBe(403);
  expect(JSON.stringify(answer.body)).not.toMatch(/ca_|Loja|notion/);
});

it("an app the bot never had is switched on only in accounts someone picked", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write" } } })).status).toBe(200);
  const held = await app("slack");
  const refused = await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "read" } } });
  expect(refused).toMatchObject({ status: 400, body: { errorKey: "serverError.bot.pickAccounts", errorParams: { app: "slack" } } });
  expect(await app("slack")).toEqual(held);
  // None is an answer too, and so are the ones picked.
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "read" }, accounts: { slack: [] } } })).status).toBe(200);
  expect(await app("slack")).toMatchObject({ on: true, level: "read", accounts: [] });
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "read" }, accounts: { slack: ["ca_time"] } } })).status).toBe(200);
  // Once it is the bot's, its level changes with no account said, and it comes back from off as it was.
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "write" } } })).status).toBe(200);
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write" } } })).status).toBe(200);
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "read" } } })).status).toBe(200);
});

it("asks for no account of an app that is used without one, and still does of one that is not connected", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", weathermap: "read" } } })).status).toBe(200);
  expect(await app("weathermap")).toMatchObject({ on: true, level: "read", accounts: [] });
  expect(await patch(editor, { connectorScopes: { apps: { notion: "write", weathermap: "read", discord: "read" } } })).toMatchObject({ status: 400, body: { errorKey: "serverError.bot.pickAccounts" } });
});

it("asks nothing of the server's own e-mail, of an app each person connects, nor of a bot that had every app", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", email: "read", gmail: "read" } } })).status).toBe(200);
  expect((await patch(editor, { connectorScopes: null })).status).toBe(200);
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "read" } } })).status).toBe(200);
});

// 2026-12-27-87: the card of the map draws no more for who only edits a bot than their routes answer: the folder their
// copy of the bot carries, and nothing of its resources.
it("who only edits reads the folder in their copy of the bot, and no resource of it", async () => {
  const helper = server.cookieFor([]), talker = server.cookieFor([]);
  const { people } = await ok(server.ownerCookie(), "GET", "/api/team/people");
  const key = async (who: string) => { const { email } = (await ok(who, "GET", "/api/identity/me")).person; return people.find((one: Any) => one.email === email).key as string; };
  await ok(server.ownerCookie(), "PATCH", `/api/bots/${bot}`, { cwd: process.cwd() });
  await ok(server.ownerCookie(), "PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [await key(helper)]: "edit", [await key(talker)]: "chat" } });
  const copy = async (who: string) => (await ok(who, "GET", "/api/bots?messages=0")).bots.find((one: Any) => one.id === bot);
  expect((await copy(helper)).cwd).toBe(process.cwd());
  expect((await copy(talker)).cwd).toBeUndefined();
  for (const path of ["resources", "skills", "memory", "capabilities"]) expect([path, (await call(helper, "GET", `/api/bots/${bot}/${path}`)).status]).toEqual([path, 403]);
  const reading = await ok(helper, "GET", "/api/studio");
  expect(reading.nodes.find((one: Any) => one.id === `bot:${bot}`).items).toBe("withheld");
  expect(reading.items.filter((one: Any) => one.holder === `bot:${bot}`)).toEqual([]);
});
