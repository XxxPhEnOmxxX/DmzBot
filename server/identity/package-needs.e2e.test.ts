// A package brought in by a person who does not manage bots (2026-12-27-89, T12): with the yes to its list, the bot is no
// wider than one the same person makes, by either route that takes a file.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer, root: string, member: string;
const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await server.answer(method, path, cookie, {}, body);
  return { status: answer.status, body: answer.body as any };
};
const bots = async () => (await send(root, "GET", "/api/bots")).body.bots as any[];
const requested = () => { const file = join(dirname(server.dumpPath), "connection-requests.json"); return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).requests as { bot: string; item: string; origin: string }[]) : []; };
const WANTED = ["web", "browser", "computer"];
const document = () => {
  const file = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "shared", "package-fixtures", "full-team.v2.json"), "utf8"));
  file.package.agents[0].needs = WANTED;
  return file;
};
const LIMITS = { browser: false, composio: false, mcpServers: [], computer: "off", toolScope: { deny: ["native:bash"] } };

beforeAll(async () => {
  server = await startIdentityServer();
  root = server.ownerCookie();
  // `server.manage` is what the import of a team file takes; neither of the two manages bots.
  member = server.cookieFor(["bots.create", "server.manage"]);
  const saved = await send(root, "PATCH", "/api/config", { newBotDefaults: { profile: LIMITS } });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the yes of who does not manage bots", () => {
  it.each(["/api/share/import", "/api/teams/import"])("%s is held to the administrator's default", async (route) => {
    const made = await send(member, "POST", "/api/bots", { name: "Feito à mão", connections: WANTED });
    expect(made.status).toBe(201);
    const before = new Set((await bots()).map((bot) => bot.id));
    const file = document(), needs = { [file.package.agents[0].key]: WANTED };
    const answer = route === "/api/share/import"
      ? await send(member, "POST", route, { files: { "team.dmzbot.json": JSON.stringify(file) }, needs })
      : await send(member, "POST", `${route}?needs=${encodeURIComponent(JSON.stringify(needs))}`, file);
    expect(answer.status, JSON.stringify(answer.body).slice(0, 400)).toBe(201);
    const all = await bots(), brought = all.find((bot) => !before.has(bot.id) && bot.installedPackage?.agentKey === file.package.agents[0].key), own = all.find((bot) => bot.id === made.body.bot.id);
    expect(own).toMatchObject({ connections: ["web"], browser: false, composio: false, computer: "off" });
    expect(brought.mcpServers, "nor a server the file brings").toEqual([]);
    expect(brought).toMatchObject({ connections: ["web"], browser: false, composio: false, computer: "off", toolScope: { deny: expect.arrayContaining(["native:bash"]) }, managerLimits: own.managerLimits });
    expect(brought.approvalMode === "full").toBe(false);
    expect(requested().filter((one) => one.bot === brought.id).map((one) => [one.item, one.origin])).toEqual([["browser", "package"], ["computer", "package"]]);
  }, 60_000);
});
