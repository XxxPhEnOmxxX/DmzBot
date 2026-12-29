// Bot models on the real server (2026-12-27-89): a model connects only what whoever makes the bot could, gives no app and no
// server, and changes no bot that was already made; the organization's two are edited by who manages the server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CONNECTION_IDS } from "../../shared/connections.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer, root: string, member: string, manager: string, trusted: string, talks: string;
const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  return { status, body: answer as any };
};
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await send(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const make = (cookie: string, more: object = {}) => ok(cookie, "POST", "/api/bots", { name: "Caixa", ...more });
const bots = async () => (await ok(root, "GET", "/api/bots")).bots as { id: string; connections?: string[]; }[];
const connected = async (id: string) => (await bots()).find((bot) => bot.id === id)?.connections ?? [];
const edit = (id: string, connections: unknown, cookie = root) => send(cookie, "PUT", `/api/bot-models/${id}`, { connections });
/** The caller's own, made on their first request: nobody else is shown it. */
const personal = async (cookie: string) => ((await ok(cookie, "GET", "/api/bots")).bots as { connections?: string[]; defaultBot?: object }[]).find((bot) => bot.defaultBot)!;

beforeAll(async () => {
  server = await startIdentityServer({}, { mcpServers: { postiz: { command: process.execPath, args: ["--version"] } } });
  root = server.ownerCookie();
  member = server.cookieFor(["bots.create"]);
  manager = server.cookieFor(["bots.create", "bots.manage"]);
  trusted = server.cookieFor(["bots.create", "bots.manage", "bots.trust"]);
  talks = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("making a bot from a model", () => {
  it("with no New bot model saved, a bot has nothing connected", async () => {
    const { bot, missing } = await make(member);
    expect([await connected(bot.id), missing]).toEqual([[], undefined]);
  });

  it("connects a ready bot's list, and tells the app it expects as missing until someone gives it", async () => {
    const { bot, missing } = await make(member, { model: "inbox", useDefaults: false });
    expect(await connected(bot.id)).toEqual(["automations", "email"]);
    expect(missing, "each person connects their own").toEqual([{ item: "app:gmail", because: "resource", who: "connections.own" }]);
    expect((await make(member, { model: "coder", useDefaults: false })).missing).toEqual([{ item: "app:github", because: "resource", who: "connectors.manage" }]);
    expect((await ok(root, "GET", "/api/resource-grants")).grants).toEqual({});
  });

  it("tells a server as missing only while the bot does not already have it", async () => {
    const social = async () => (await make(member, { model: "social", useDefaults: false })).missing;
    expect(await social()).toEqual([{ item: "mcp:postiz", because: "resource", who: "connectors.manage" }]);
    await ok(root, "PUT", "/api/resource-grants/mcp/postiz", { scope: "all" });
    expect(await social()).toBeUndefined();
  });

  it("New bot's list goes only as far as whoever makes the bot, and a change leaves the ones made", async () => {
    expect((await edit("new", ["web", "computer"])).status).toBe(200);
    const before = await make(member), full = await make(trusted);
    expect([await connected(before.bot.id), before.missing]).toEqual([["web"], [{ item: "computer", because: "computer", who: "bots.trust" }]]);
    expect(await connected(full.bot.id)).toEqual(["web", "computer"]);
    expect((await edit("new", ["files"])).status).toBe(200);
    expect(await connected(before.bot.id)).toEqual(["web"]);
    expect(await connected((await make(manager)).bot.id)).toEqual(["files"]);
    // Asked for none of the defaults, or for a list of its own, a bot is not given the model's.
    expect(await connected((await make(manager, { useDefaults: false })).bot.id)).toEqual([]);
    expect(await connected((await make(manager, { connections: ["images"] })).bot.id)).toEqual(["images"]);
    expect(await connected((await make(manager, { model: "new", useDefaults: false })).bot.id)).toEqual(["files"]);
    await edit("new", []);
  });

  it("saving the rest of New bot keeps its list, and saving the list keeps the default AI", async () => {
    const ai = { instanceId: "claude", model: "claude-sonnet-5" };
    await ok(root, "PATCH", "/api/config", { defaultModelSelection: ai });
    await edit("new", ["web"]);
    expect((await ok(root, "GET", "/api/bot-defaults")).defaults.profile.modelSelection).toMatchObject(ai);
    await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: { soul: "Do administrador." } } });
    expect((await ok(root, "GET", "/api/bot-defaults")).defaults).toMatchObject({ connections: ["web"], profile: { soul: "Do administrador." } });
    await edit("new", []);
  });

  it("refuses a model it does not know, and the personal one, making nothing", async () => {
    const before = (await bots()).length;
    for (const model of ["nope", "__proto__", "personal", 7]) expect(await send(root, "POST", "/api/bots", { name: "X", model })).toMatchObject({ status: 400, body: { errorKey: "serverError.bot.noModel" } });
    expect((await bots()).length).toBe(before);
  });
});

describe("the organization's two models", () => {
  it("are edited by who manages the server, and by nobody else", async () => {
    for (const cookie of [member, manager, trusted, talks]) expect((await edit("new", ["web"], cookie)).status).toBe(403);
    expect((await send(talks, "GET", "/api/bot-models")).status).toBe(403);
    const ids = async (cookie: string) => ((await ok(cookie, "GET", "/api/bot-models")).models as { id: string }[]).map(({ id }) => id);
    expect([(await ids(member)).includes("personal"), (await ids(root)).includes("personal"), (await ids(member)).includes("inbox")]).toEqual([false, true, true]);
  });

  it("take a list of what can be connected and nothing else, and a ready bot is not edited", async () => {
    for (const wrong of [["nope"], ["web", "web"], "web", undefined]) expect((await edit("new", wrong)).status, JSON.stringify(wrong)).toBe(400);
    expect((await edit("inbox", ["web"])).status).toBe(404);
  });

  it("a personal bot has everything, less what the administrator's default closed; an edit is for the next ones", async () => {
    const first = server.cookieFor([]);
    const one = await personal(first);
    expect(one.connections).toEqual([...CONNECTION_IDS]);
    await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: { browser: false, computer: "off" } } });
    expect((await personal(server.cookieFor(["connections.own"]))).connections).toEqual(CONNECTION_IDS.filter((id) => id !== "browser" && id !== "computer"));
    expect((await edit("personal", ["web", "browser"])).status).toBe(200);
    expect((await personal(server.cookieFor(["bots.create", "connections.own"]))).connections).toEqual(["web"]);
    expect((await personal(first)).connections).toEqual([...CONNECTION_IDS]);
  });
});
