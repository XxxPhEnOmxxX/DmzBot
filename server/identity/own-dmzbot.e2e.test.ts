// Each person's own DmzBot on the real server in server mode (ADR 0011): made on their first request, once, and never
// seen or shared with anyone else, an admin and the Owner included.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { personKeyOf } from "../person-key.ts";
import { IDENTITY_SESSION_COOKIE } from "./server-mode.ts";
import { createSession } from "./sessions.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string }; name: string };

const botsOf = async (server: IdentityServer, cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[];
const dmzBotsOf = async (server: IdentityServer, cookie: string) => (await botsOf(server, cookie)).filter((bot) => bot.defaultBot);
const keyOf = async (server: IdentityServer, cookie: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", cookie)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", cookie)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};

describe("a person's own DmzBot on a server", () => {
  let server: IdentityServer;
  let owner: string, ana: string, diego: string, manager: string;
  let anaKey: string, anaBot: Bot;
  const anaId = () => server.database((db) => (db.prepare("SELECT id FROM people").all() as { id: string }[]).find((row) => personKeyOf(row.id) === anaKey)!.id);

  beforeAll(async () => {
    server = await startIdentityServer();
    owner = server.ownerCookie();
    ana = server.cookieFor([]);
    diego = server.cookieFor([]);
    manager = server.cookieFor(["bots.manage"]);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is made by Ana's first request, marked with her key", async () => {
    const mine = await dmzBotsOf(server, ana);
    anaKey = await keyOf(server, ana);
    expect(mine.map((bot) => bot.defaultBot)).toEqual([{ person: anaKey }]);
    anaBot = mine[0]!;
    // Her main conversation is hers from the first frame: she reads it.
    expect((await server.answer("GET", `/api/threads/${anaBot.threadId}/messages`, ana)).status).toBe(200);
  });

  it("is not made again by her next requests, two at once included", async () => {
    await Promise.all([dmzBotsOf(server, ana), dmzBotsOf(server, ana), server.answer("GET", "/api/team/people", ana)]);
    expect((await dmzBotsOf(server, ana)).map((bot) => bot.id)).toEqual([anaBot.id]);
  });

  it("is made once for a person whose first requests arrive together", async () => {
    const bia = server.cookieFor([]);
    const first = await Promise.all([1, 2, 3, 4].map(() => dmzBotsOf(server, bia)));
    expect(first.every((list) => list.length <= 1)).toBe(true);
    expect((await dmzBotsOf(server, bia)).map((bot) => bot.defaultBot?.person)).toEqual([await keyOf(server, bia)]);
  });

  it("is her own and no other person's, the owner's and a manager's included", async () => {
    for (const other of [diego, manager, owner]) {
      const mine = await dmzBotsOf(server, other);
      expect(mine.map((bot) => bot.defaultBot?.person)).toEqual([await keyOf(server, other)]);
      expect((await botsOf(server, other)).map((bot) => bot.id)).not.toContain(anaBot.id);
      expect((await server.answer("GET", `/api/threads/${anaBot.threadId}/messages`, other)).status).toBe(404);
    }
  });

  it("is never given to someone else: the shared one does not exist and a manager's access change finds no bot", async () => {
    for (const cookie of [ana, diego, manager, owner]) {
      expect((await botsOf(server, cookie)).filter((bot) => bot.defaultBot && !bot.defaultBot.person)).toEqual([]);
    }
    for (const other of [manager, owner]) {
      const refused = await server.answer("PUT", `/api/bots/${anaBot.id}/access`, other, {}, { everyone: "chat", people: {} });
      expect(refused.status).toBe(404);
    }
    expect((await dmzBotsOf(server, diego)).every((bot) => bot.id !== anaBot.id)).toBe(true);
  });

  it("is not given to anyone by its own person, even one who manages bots", async () => {
    const keeper = server.cookieFor(["bots.manage"]);
    const [own] = await dmzBotsOf(server, keeper);
    const refused = await server.answer("PUT", `/api/bots/${own!.id}/access`, keeper, {}, { everyone: "chat", people: {} });
    expect(refused.status).toBe(409);
    expect((await dmzBotsOf(server, keeper)).map((bot) => bot.id)).toEqual([own!.id]);
  });

  it("stays the same one when her address changes", async () => {
    server.database((db) => db.prepare("UPDATE people SET email = ? WHERE id = ?").run("ana.souza@acme.test", anaId()));
    expect(await keyOf(server, ana)).toBe(anaKey);
    expect((await dmzBotsOf(server, ana)).map((bot) => bot.id)).toEqual([anaBot.id]);
  });

  it("outlives her deactivation seen only by who manages bots, without her conversation, and is hers alone again with her, with no other born", async () => {
    const id = anaId();
    server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(id));
    expect((await botsOf(server, diego)).map((bot) => bot.id)).not.toContain(anaBot.id);
    for (const keeper of [manager, owner]) {
      const seen = (await botsOf(server, keeper)).find((bot) => bot.id === anaBot.id) as (Bot & { tasks?: { threadId: string }[] }) | undefined;
      expect(seen, "configured by who manages bots").toBeDefined();
      expect((seen?.tasks ?? []).map((task) => task.threadId), "none of her conversations is listed").not.toContain(anaBot.threadId);
      expect((await server.answer("GET", `/api/threads/${anaBot.threadId}/messages`, keeper)).status, "nor opens").toBe(404);
    }
    server.database((db) => db.prepare("UPDATE people SET state = 'active' WHERE id = ?").run(id));
    for (const keeper of [manager, owner]) expect((await botsOf(server, keeper)).map((bot) => bot.id)).not.toContain(anaBot.id);
    const back = server.database((db) => `${IDENTITY_SESSION_COOKIE}=${createSession(db, { person: { id, profileId: (db.prepare("SELECT profile_id AS p FROM people WHERE id = ?").get(id) as { p: string }).p }, deviceId: null, verified: true }).token}`);
    expect((await dmzBotsOf(server, back)).map((bot) => bot.id)).toEqual([anaBot.id]);
  });
});

// A DmzBot holds a Chief's powers only while its person manages bots right now: the engine is handed the tool switch.
describe("a person's own DmzBot and a Chief's powers on a server", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" }); }, 120_000);
  afterAll(async () => { await server?.stop(); });

  const toolSwitchOf = async (cookie: string) => {
    rmSync(server.dumpPath, { force: true });
    const [own] = await dmzBotsOf(server, cookie);
    const sent = await server.answer("POST", `/api/bots/${own!.id}/messages`, cookie, {}, { text: "Stay active.", threadId: own!.threadId, sendId: randomUUID() });
    expect(sent.status).toBeLessThan(300);
    await expect.poll(() => existsSync(server.dumpPath), { timeout: 30_000 }).toBe(true);
    const dump = JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } };
    await server.answer("POST", `/api/bots/${own!.id}/interrupt`, cookie, {}, { threadId: own!.threadId });
    const { DMZ_TEAM_TOOLS, DMZ_DMZBOT_TOOLS } = dump.mcpConfig.mcpServers.agents!.env;
    return { DMZ_TEAM_TOOLS, DMZ_DMZBOT_TOOLS };
  };

  it("holds them for the person who manages bots, not for one who does not, and loses them with the permission", async () => {
    const manager = server.cookieFor(["bots.manage"]);
    const plain = server.cookieFor([]);
    // DMZ_DMZBOT_TOOLS shows only the notification pair, which reads its own person's list.
    expect(await toolSwitchOf(plain)).toEqual({ DMZ_TEAM_TOOLS: "0", DMZ_DMZBOT_TOOLS: "1" });
    expect(await toolSwitchOf(manager)).toEqual({ DMZ_TEAM_TOOLS: "1", DMZ_DMZBOT_TOOLS: "1" });

    const id = server.profileOf(manager);
    const listed = await server.answer("GET", "/api/identity/profiles", server.ownerCookie());
    const profile = (listed.body.profiles as { id: string; name: string; updatedAt: number }[]).find((item) => item.id === id)!;
    const saved = await server.answer("PATCH", `/api/identity/profiles/${id}`, server.ownerCookie(), {}, { name: profile.name, requiresCode: false, permissions: ["audit.view"], updatedAt: profile.updatedAt });
    expect(saved.status).toBe(200);
    expect(await toolSwitchOf(manager)).toEqual({ DMZ_TEAM_TOOLS: "0", DMZ_DMZBOT_TOOLS: "1" });
  }, 180_000);
});
