// What a bot is set up with, in a team backup on the real server: it goes out whole for who edits the bot, comes back
// whole, and a file that lost it is refused (2026-12-28-02).
import { request, type IncomingHttpHeaders } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
const SET = { soul: "MARCA-INSTRUCOES nunca passe de cem mil.", connectorTools: { gmail: { tools: ["GMAIL_MARCA"] } }, toolScope: { deny: ["mcp:marca-escopo:send"] }, toolsOff: ["images"],
  approvalMode: "ask", outbound: { policy: "ask" }, xResearch: false, voiceNotes: false, memoryUpkeep: false, memoryLearnAboutMe: false };

let server: IdentityServer, owner: string, keeper: string, keeperKey: string, keeperName: string;
const send = (cookie: string, method: string, path: string, body?: unknown) => server.answer(method, path, cookie, {}, body);
const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const { status, body: answer } = await send(cookie, method, path, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer as Any;
};
const make = async (name: string, access: unknown) => {
  const { bot } = await ok(owner, "POST", "/api/bots", { name, visibility: "everyone" });
  await ok(owner, "PATCH", `/api/bots/${bot.id}`, SET);
  await ok(owner, "PUT", `/api/bots/${bot.id}/access`, access);
  // A backup holds bots with a conversation its reader reads: the keeper opens one of their own in each.
  await ok(keeper, "POST", `/api/bots/${bot.id}/tasks`, {});
};
const backup = (cookie: string) => ok(cookie, "POST", "/api/teams/export", { format: "backup" });
const named = (file: Any, name: string) => (file.bots as Any[]).find((bot) => bot.name === name);

beforeAll(async () => {
  server = await startIdentityServer({});
  owner = server.ownerCookie();
  keeper = server.cookieFor(["server.manage"]);
  const { person } = await ok(keeper, "GET", "/api/identity/me");
  ({ key: keeperKey, name: keeperName } = ((await ok(owner, "GET", "/api/team/people")).people as { key: string; name: string; email: string }[]).find(({ email }) => email === person.email)!);
  await make("Cotador", { everyone: "chat", people: {} });
  await make("Fiscal", { everyone: "none", people: { [keeperKey]: "edit" } });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("what a bot is set up with, in a team backup", () => {
  it("goes out whole, and comes back with the instructions and every limit", async () => {
    const file = await backup(owner);
    expect(named(file, "Cotador")).toMatchObject(SET);
    const { bots } = await ok(owner, "POST", "/api/teams/import", file);
    const copy = ((await ok(owner, "GET", "/api/bots")).bots as Any[]).find(({ id }) => id === named({ bots }, "Cotador 2")!.id)!;
    // App permissions never come from a file: the copy starts with none.
    expect(copy).toMatchObject({ ...SET, connectorTools: {}, mcpServers: [], composio: false, browser: false, computer: "off" });
  }, 60_000);

  it("holds only bots the person may edit, and says how many stayed out", async () => {
    const file = await backup(keeper);
    expect(named(file, "Fiscal")).toMatchObject(SET);
    expect(JSON.stringify(file.bots).split("MARCA-INSTRUCOES")).toHaveLength(2);
    expect(named(file, "Cotador")).toBeUndefined();
    expect(file.warnings).toContain("1 bot(s) are not included because you may not edit them.");
    // The starter bot, seen and never talked to, is said too: the file does not pass for a whole one.
    expect(file.warnings).toContain("1 bot(s) are not included because none of their conversations is yours to read.");
    expect(file.botsLeftOut).toBe(2);
  });

  it("says beside the file, and in the activity log, how many bots went and how many stayed", async () => {
    const { headers, file } = await new Promise<{ headers: IncomingHttpHeaders; file: Any }>((resolve, reject) => {
      const sent = JSON.stringify({ format: "backup" });
      request({
        host: "127.0.0.1", port: server.port(), method: "POST", path: "/api/teams/export",
        headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie: keeper, "content-type": "application/json", "content-length": Buffer.byteLength(sent) },
      }, (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ headers: res.headers, file: JSON.parse(text) as Any }));
      }).on("error", reject).end(sent);
    });
    expect([headers["x-dmzbot-backup-bots"], headers["x-dmzbot-backup-bots-left-out"]]).toEqual([String(file.bots?.length), "2"]);
    const { entries } = await ok(owner, "GET", "/api/admin-activity?what=all");
    const rows = (entries as Any[]).filter(({ action }) => action === "bot.backup");
    expect(rows[0]).toMatchObject({ after: { botsIncluded: file.bots.length, botsLeftOut: 2 }, who: keeperName });
    expect(JSON.stringify(rows)).not.toContain("MARCA");  });

  it("is refused, with the reason, when a bot in it has no instructions field, and makes nothing", async () => {
    const file = await backup(owner), before = ((await ok(owner, "GET", "/api/bots")).bots as Any[]).length;
    const { soul: _soul, toolScope: _toolScope, toolsOff: _toolsOff, connectorTools: _connectorTools, ...cut } = named(file, "Cotador")!;
    const answer = await send(owner, "POST", "/api/teams/import", { ...file, bots: file.bots.map((bot: Any) => (bot.key === cut.key ? cut : bot)) });
    expect(answer.status).toBe(400);
    expect((answer.body as Any).error).toMatch(/Cotador.*without its settings.*Export it again/s);
    expect((await ok(owner, "GET", "/api/bots")).bots).toHaveLength(before);
  });
});
