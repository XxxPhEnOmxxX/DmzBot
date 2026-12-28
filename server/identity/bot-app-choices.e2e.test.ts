// What a bot uses of the company's apps and servers, for who edits it (2026-12-28-04): on or off, how far, and in which
// accounts; and an app nobody knows the accounts of is not switched on in every one. Loopback Composio, fake engine.
import { afterAll, beforeAll, expect, it } from "vitest";

import { startFakeConnectedApps, type FakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, apps: FakeConnectedApps, editor: string, reader: string, bot: string;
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
  apps.connected.slack = apps.connected.notion = true;
  apps.accounts.notion = [{ id: "ca_loja", alias: "Loja", status: "ACTIVE" }, { id: "ca_marca", alias: "MARCA-DE-OUTRA-CONTA", status: "ACTIVE" }] as never;
  apps.accounts.slack = [{ id: "ca_time", alias: "Time", status: "ACTIVE" }] as never;
  server = await startIdentityServer({ ...apps.env }, { mcpServers: Object.fromEntries(["um", "dois"].map((name) => [name, { command: process.execPath, args: ["--version"], enabled: true }])) });
  editor = server.cookieFor(["bots.create"]);
  reader = server.cookieFor(["bots.manage"]);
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

it("says none of it to who cannot edit the bot", async () => {
  await ok(reader, "PUT", `/api/bots/${bot}/access`, { everyone: "chat", people: {} });
  const answer = await call(server.cookieFor(["audit.view"]), "GET", `/api/bots/${bot}/resources`);
  for (const one of answer.status === 200 ? answer.body.apps as Any[] : []) expect(Object.keys(one).sort()).toEqual(["released", "slug"]);
});

it("an app the bot never had is switched on only in accounts someone picked", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write" } } })).status).toBe(200);
  const held = await app("slack");
  // It was switched off just now from a bot that once had a list, so nothing is remembered of it.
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

it("asks nothing of the server's own e-mail, of an app each person connects, nor of a bot that had every app", async () => {
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", email: "read", gmail: "read" } } })).status).toBe(200);
  expect((await patch(editor, { connectorScopes: null })).status).toBe(200);
  expect((await patch(editor, { connectorScopes: { apps: { notion: "write", slack: "read" } } })).status).toBe(200);
});
