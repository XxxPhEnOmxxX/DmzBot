// A bot's owner sets up their own bot on a server without bots.manage (2026-12-17-09); nobody else gains anything, and
// nothing another person said on a shared bot reaches the owner through it.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let admin: string, ana: string, bia: string;
let bot: { id: string };
let biaChat: string, biaPrepared: string;

type Route = [method: string, path: string, body?: unknown];
const ownRoutes = (): Route[] => [
  ["GET", "/memory"], ["PUT", "/memory", { text: "- likes short answers" }], ["GET", "/memory/capacity"], ["GET", "/memory/file"],
  ["GET", "/memory/journal"], ["GET", "/memory/upkeep"],
  ["GET", "/soul"], ["GET", "/system-prompt"], ["GET", "/overview"], ["GET", "/history"],
  ["POST", "/history/rollback", {}], ["POST", "/soul/apply-file", {}], ["POST", "/soul/discard-file", {}],
  ["GET", "/skills"], ["POST", "/skill-template", {}], ["PATCH", "/skills/nothing-here", { enabled: false }],
  ["GET", "/activity"], ["POST", "/avatar/generate", { prompt: "x".repeat(401) }],
  ["POST", "/projects", { name: "Plans" }], ["PATCH", "/projects/order", { projectIds: [] }], ["DELETE", "/saved-steps/abc"],
  ["DELETE", "/prepared-tasks/abc"],
];
const ask = (cookie: string, [method, path, body]: Route) => server.answer(method, `/api/bots/${bot.id}${path}`, cookie, {}, body ?? {});

beforeAll(async () => {
  server = await startIdentityServer();
  admin = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  bia = server.cookieFor([]);
  const made = await server.answer("POST", "/api/bots", ana, {}, { name: "Vera" });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  bot = made.body.bot as { id: string };
  // Bia may edit the bot and is still not its owner.
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, admin, {}, { everyone: "edit", people: {} })).status).toBe(200);
  const chat = await server.answer("POST", `/api/bots/${bot.id}/tasks`, bia, {}, {});
  biaChat = (chat.body.task as { threadId: string }).threadId;
  const ahead = await server.answer("POST", `/api/bots/${bot.id}/tasks`, bia, {}, { prepare: true, select: false, sendId: randomUUID() });
  biaPrepared = String(ahead.body.prepared ?? "");
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a bot's owner", () => {
  it("sets up the bot without bots.manage", async () => {
    for (const route of ownRoutes()) {
      const res = await ask(ana, route);
      expect(res.status, `${route[0]} ${route[1]}: ${JSON.stringify(res.body)}`).not.toBe(403);
      expect(res.status).not.toBe(401);
    }
  }, 90_000);

  it("is the only one the bot's setup opens to without bots.manage", async () => {
    for (const route of ownRoutes()) {
      const res = await ask(bia, route);
      expect(res.status, `${route[0]} ${route[1]}: ${JSON.stringify(res.body)}`).toBe(403);
    }
    expect((await ask(admin, ["GET", "/soul"])).status).toBe(200);
  }, 90_000);

  it("gets nothing that reaches other people or the company", async () => {
    const refused: Route[] = [
      ["PUT", "/access", { everyone: "view", people: {} }], ["DELETE", ""], ["DELETE", "/skills/x?scope=all-bots"],
      ["PUT", "/skills/x/all-bots"], ["POST", "/skills/x/share"], ["GET", "/computer"], ["GET", "/command-allowlist"],
    ];
    for (const route of refused) {
      const res = await ask(ana, route);
      expect(res.status, `${route[0]} ${route[1]}: ${JSON.stringify(res.body)}`).toBe(403);
    }
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { approvalMode: "full" })).status).toBe(403);
  });

  it("does not reach another person's conversation through the bot", async () => {
    expect((await ask(ana, ["GET", `/memory/thread/${biaChat}`])).status).toBe(404);
    expect((await ask(ana, ["PUT", `/memory/thread/${biaChat}`, { text: "rewritten" }])).status).toBe(404);
    expect(biaPrepared).not.toBe("");
    expect((await ask(ana, ["DELETE", `/prepared-tasks/${biaPrepared}`])).status).toBe(404);
    const seen = JSON.stringify([(await ask(ana, ["GET", "/activity"])).body, (await ask(ana, ["GET", "/overview"])).body, (await ask(ana, ["GET", "/history"])).body]);
    expect(seen).not.toContain(biaChat);
  });

  it("stops setting it up once the bot is handed on", async () => {
    const people = (await server.answer("GET", "/api/team/people", ana)).body.people as { key: string }[];
    const me = (await server.answer("GET", `/api/bots`, ana)).body.bots as { id: string; createdBy?: string }[];
    const mine = me.find((one) => one.id === bot.id)?.createdBy;
    const other = people.find((person) => person.key !== mine)!.key;
    expect((await server.answer("PUT", `/api/bots/${bot.id}/reports-to`, ana, {}, { person: other })).status).toBe(200);
    expect((await ask(ana, ["GET", "/soul"])).status).toBe(403);
  });
});
