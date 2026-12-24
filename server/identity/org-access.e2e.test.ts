// A bot's group on the real server (ADR 0014; 2026-12-13-11 F4): its people use the bot, they lose it the moment they
// leave, an open stream included, and nobody reads another person's private conversation.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, gina: string, mia: string, manager: string;
let bot: string, unit: string;

type Listed = { id: string; yourAccess?: string };
const call = (cookie: string, method: string, path: string, body?: unknown) => server.answer(method, path, cookie, {}, body ?? {});
const status = async (cookie: string, method: string, path: string, body?: unknown) => (await call(cookie, method, path, body)).status;
const me = async (cookie: string) => ((await call(cookie, "GET", "/api/identity/me")).body.person as { id: string }).id;
const seen = async (cookie: string) => ((await call(cookie, "GET", "/api/bots")).body.bots as Listed[]).find((one) => one.id === bot);
const talk = async (cookie: string, title: string) => ((await call(cookie, "POST", `/api/bots/${bot}/tasks`, { title })).body.task as { threadId: string } | undefined)?.threadId;

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  [gina, mia, manager] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor(["bots.manage"])];
  bot = ((await call(owner, "POST", "/api/bots", { name: "Caixa" })).body.bot as { id: string }).id;
  unit = ((await call(owner, "POST", "/api/org/units", { name: "Sul" })).body.unit as { id: string }).id;
  expect(await status(owner, "PUT", `/api/org/units/${unit}/people/${await me(gina)}`, { role: "responsible" })).toBe(200);
}, 180_000);
afterAll(async () => { await server?.stop(); });

describe("a bot put in a group", () => {
  let mias: string, private_: string;

  it("is given to nobody before it is put there", async () => {
    expect(await seen(mia)).toBeUndefined();
    expect(await seen(gina)).toBeUndefined();
  }, 30_000);

  it("is the responsible's to use and edit, and a member's once they join", async () => {
    expect(await status(mia, "PUT", `/api/bots/${bot}/unit`, { unitId: unit })).toBe(403);
    expect(await status(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: unit })).toBe(200);
    expect(await seen(gina)).toMatchObject({ yourAccess: "edit" });
    expect(await call(gina, "POST", `/api/bots/${bot}/tasks`, { title: "Da responsável" })).toMatchObject({ status: 201 });
    expect(await seen(mia)).toBeUndefined();
    expect(await status(owner, "PUT", `/api/org/units/${unit}/people/${await me(mia)}`, { role: "member" })).toBe(200);
    expect(await seen(mia)).toMatchObject({ yourAccess: "chat" });
    mias = (await talk(mia, "Da Mia"))!;
    expect(await status(mia, "GET", `/api/threads/${mias}/messages`)).toBe(200);
  }, 60_000);

  it("opens nobody else's private conversation, to a member, the responsible or whoever only manages bots", async () => {
    private_ = (await talk(owner, "Só minha"))!;
    for (const who of [mia, gina, manager]) expect(await status(who, "GET", `/api/threads/${private_}/messages`)).toBe(404);
    for (const who of [gina, manager, owner]) expect(await status(who, "GET", `/api/threads/${mias}/messages`)).toBe(404);
  }, 30_000);

  it("is taken from who leaves the group at once, their open stream ended", async () => {
    const stream = server.stream(mia);
    await stream.waitFor((event) => event.event === "hello");
    expect(await status(owner, "DELETE", `/api/org/units/${unit}/people/${await me(mia)}`)).toBe(200);
    await stream.closed();
    expect(await seen(mia)).toBeUndefined();
    expect(await status(mia, "GET", `/api/threads/${mias}/messages`)).toBe(404);
  }, 60_000);

  it("is given back to no one once it leaves the group, and the group with a bot is not archived", async () => {
    expect(await status(owner, "DELETE", `/api/org/units/${unit}`)).toBe(409);
    const stream = server.stream(gina);
    await stream.waitFor((event) => event.event === "hello");
    expect(await status(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: null })).toBe(200);
    await stream.closed();
    expect(await seen(gina)).toBeUndefined();
    expect(await status(owner, "DELETE", `/api/org/units/${unit}`)).toBe(200);
  }, 60_000);
});
