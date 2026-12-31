import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { botTarget, mcpResource, appResource } from "../../shared/resource-grants.ts";
import { json, readBody } from "../harness/http.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createResourceGrantRoutes, type ResourceGrantRouteDeps } from "./resource-grants.ts";
import { dispatchRoutes } from "./table.ts";

let server: Server | undefined;
const closes: (() => void)[] = [];
afterEach(async () => {
  for (const close of closes.splice(0)) close();
  const active = server;
  server = undefined;
  if (active) await new Promise<void>((resolve, reject) => active.close((error) => error ? reject(error) : resolve()));
});

const BOTS = [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta", mcpServers: ["crm"] }];
const STORED = {
  crm: { type: "http", url: "https://crm.example/mcp", enabled: true },
  erp: { type: "http", url: "https://erp.example/mcp", enabled: false },
  mine: { type: "http", url: "https://mine.example/mcp", enabled: true, bot: "a" },
  other: { type: "http", url: "https://other.example/mcp", enabled: true, bot: "b" },
};

async function serve(overrides: Partial<ResourceGrantRouteDeps> = {}) {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const grants = createResourceGrants(db);
  const route = createResourceGrantRoutes({
    grants,
    mcpServers: () => STORED,
    connectedApps: async () => ["gmail", "slack", "notion"],
    personApps: () => ["notion"],
    appReleased: (botId, slug) => grants.granted(botId, appResource(slug)),
    bot: (id) => BOTS.find((bot) => bot.id === id) ?? null,
    edits: () => false,
    appAccounts: async () => ({}),
    group: (id) => id === "sales" || id === "support",
    cutTakesEffect: (name) => (name === "crm" ? "now" : "next-turn"),
    ...overrides,
  });
  const active = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    await dispatchRoutes([route], { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: ownerTestSession(), json, readBody });
  });
  server = active;
  await new Promise<void>((ready) => active.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(active.address() as AddressInfo).port}`;
  const get = async (path: string) => { const answer = await fetch(`${base}${path}`); return { status: answer.status, body: await answer.json() }; };
  const put = async (path: string, body: unknown, type = "application/json") => {
    const answer = await fetch(`${base}${path}`, { method: "PUT", headers: { "content-type": type }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() };
  };
  return { grants, get, put };
}

describe("who may use each resource of the company", () => {
  it("lists what each resource was released to", async () => {
    const { grants, get } = await serve();
    grants.grant(mcpResource("crm"), "all", "system");
    grants.grant(appResource("gmail"), botTarget("a"), "system");
    expect((await get("/api/resource-grants")).body).toEqual({
      grants: { "mcp:crm": { all: true, bots: [] }, "app:gmail": { all: false, bots: ["a"] } },
    });
  });

  it("sets the choice of all bots, these bots, or nobody", async () => {
    const { grants, put } = await serve();
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: ["a", "b"] })).body).toEqual({ resource: "mcp:crm", all: false, bots: ["a", "b"] });
    expect(grants.granted("a", mcpResource("crm"))).toBe(true);
    expect((await put("/api/resource-grants/mcp/crm", { scope: "all" })).body).toEqual({ resource: "mcp:crm", all: true, bots: [] });
    expect(grants.list(mcpResource("crm"))).toHaveLength(1);
    expect((await put("/api/resource-grants/mcp/crm", { scope: "none" })).status).toBe(200);
    expect(grants.granted("a", mcpResource("crm"))).toBe(false);
  });

  it("releases to groups beside bots, keeps them when the choice doesn't name groups, and clears them with nobody", async () => {
    const { grants, put, get } = await serve();
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: ["a"], groups: ["sales", "support"], through: [] })).body)
      .toEqual({ resource: "mcp:crm", all: false, bots: ["a"], groups: ["sales", "support"], through: [] });
    expect((await get("/api/resource-grants")).body).toEqual({ grants: { "mcp:crm": { all: false, bots: ["a"], groups: ["sales", "support"], through: [] } } });
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: ["b"] })).body).toMatchObject({ bots: ["b"], groups: ["sales", "support"] });
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: ["b"], groups: ["sales"] })).body).toMatchObject({ groups: ["sales"], takesEffect: "now" });
    expect((await put("/api/resource-grants/mcp/crm", { scope: "none" })).body).toEqual({ resource: "mcp:crm", all: false, bots: [], takesEffect: "now" });
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: [], groups: ["ghost"] })).status).toBe(400);
    expect(grants.list()).toEqual([]);
  });

  it("says when a withdrawal takes effect, and only when something was withdrawn", async () => {
    const { put } = await serve();
    expect((await put("/api/resource-grants/mcp/erp", { scope: "all" })).body).not.toHaveProperty("takesEffect");
    expect((await put("/api/resource-grants/mcp/erp", { scope: "bots", bots: ["a"] })).body).toMatchObject({ takesEffect: "next-turn" });
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: ["a"] })).body).not.toHaveProperty("takesEffect");
    expect((await put("/api/resource-grants/mcp/crm", { scope: "none" })).body).toMatchObject({ takesEffect: "now" });
    expect((await put("/api/resource-grants/app/gmail", { scope: "all" })).body).not.toHaveProperty("takesEffect");
    expect((await put("/api/resource-grants/app/gmail", { scope: "none" })).body).toMatchObject({ takesEffect: "now" });
  });

  it("refuses what is not a resource of the company, an unknown bot, and a bad choice", async () => {
    const { grants, put } = await serve();
    for (const path of ["mcp/nothing", "app/notion", "app/unknown", "mcp/mine"]) {
      expect((await put(`/api/resource-grants/${path}`, { scope: "all" })).status, path).toBe(404);
    }
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: ["ghost"] })).status).toBe(400);
    expect((await put("/api/resource-grants/mcp/crm", { scope: "some" })).status).toBe(400);
    expect((await put("/api/resource-grants/mcp/crm", { scope: "all" }, "text/plain")).status).toBe(415);
    expect(grants.list()).toEqual([]);
  });

  it("says nothing is releasable when the apps cannot be listed", async () => {
    const { put } = await serve({ connectedApps: async () => { throw new Error("down"); } });
    expect((await put("/api/resource-grants/app/gmail", { scope: "all" })).status).toBe(502);
  });
});

describe("who gets it through a group", () => {
  it("is told apart from the bots released by name, on the list and on the answer to a choice", async () => {
    const { grants, put, get } = await serve();
    grants.readGroupsWith({ botIds: () => ["a", "b"], lineOf: (id) => (id === "b" ? ["sales"] : []), nameOf: (id) => id });
    expect((await put("/api/resource-grants/mcp/crm", { scope: "bots", bots: [], groups: ["sales"] })).body).toMatchObject({ groups: ["sales"], through: ["b"] });
    expect((await get("/api/resource-grants")).body).toEqual({ grants: { "mcp:crm": { all: false, bots: [], groups: ["sales"], through: ["b"] } } });
  });
});

describe("what one bot gets", () => {
  it("lists the bot's servers and apps with whether each is released to it, never who else has them", async () => {
    const { grants, get } = await serve();
    grants.grant(mcpResource("crm"), botTarget("b"), "system");
    grants.grant(mcpResource("erp"), botTarget("a"), "system");
    grants.grant(mcpResource("mine"), botTarget("a"), "system");
    grants.grant(appResource("gmail"), "all", "system");
    expect((await get("/api/bots/a/resources")).body).toEqual({
      mcp: [
        { name: "crm", enabled: true, on: true, released: false },
        { name: "erp", enabled: false, on: false, released: true },
        { name: "mine", enabled: true, on: true, released: true },
      ],
      apps: [{ slug: "gmail", released: true }, { slug: "slack", released: false }],
    });
    const forB = (await get("/api/bots/b/resources")).body as { mcp: Array<{ name: string; on: boolean }> };
    expect(forB.mcp.map((server) => [server.name, server.on])).toEqual([["crm", true], ["erp", false], ["other", false]]);
  });

  it("tells who edits the bot, and only them, how it uses each app and in which accounts", async () => {
    const scoped = { id: "a", name: "Alpha", connectorScopes: { apps: { gmail: "read" as const }, accounts: { gmail: ["ca_1", "ca_gone"] } } };
    const appAccounts = async () => ({ gmail: [{ id: "ca_1", alias: "Shop" }, { id: "ca_2", alias: "Not this bot's" }], slack: [{ id: "ca_3" }] });
    const apps = async (over: Partial<ResourceGrantRouteDeps>) => ((await (await serve({ bot: () => scoped, appAccounts, ...over })).get("/api/bots/a/resources")).body as { apps: unknown[] }).apps;
    expect(await apps({ edits: () => true })).toEqual([
      { slug: "gmail", released: false, on: true, level: "read", accounts: [{ id: "ca_1", name: "Shop" }, { id: "ca_gone" }] },
      { slug: "slack", released: false, on: false },
    ]);
    expect(await apps({ edits: () => false })).toEqual([{ slug: "gmail", released: false }, { slug: "slack", released: false }]);
    // A list of accounts that could not be read takes the names away, never the rest.
    expect(await apps({ edits: () => true, appAccounts: () => Promise.reject(new Error("down")) })).toEqual([
      { slug: "gmail", released: false, on: true, level: "read", accounts: [{ id: "ca_1" }, { id: "ca_gone" }] },
      { slug: "slack", released: false, on: false },
    ]);
  });

  it("tells nobody, not who edits the bot either, the names of the apps each person connects for themselves", async () => {
    for (const edits of [true, false]) {
      const { body } = await (await serve({ edits: () => edits })).get("/api/bots/a/resources");
      expect(body, `edits: ${edits}`).not.toHaveProperty("personApps");
      expect(JSON.stringify(body), `edits: ${edits}`).not.toContain("notion");
    }
  });

  it("answers 404 for a bot that is not there", async () => {
    const { get } = await serve();
    expect((await get("/api/bots/ghost/resources")).status).toBe(404);
  });
});
