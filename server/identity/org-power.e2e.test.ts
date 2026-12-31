// What a group's responsible may do on the real server (ADR 0014, item 2.5; 2026-12-13-11 F3): the bots of their group,
// and nothing beyond. No route puts a bot in a group yet (F4), so the data folder is written and the server restarted.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-org-power-"));
const dump = join(folder, "spawn.json");
const release = join(folder, "release");
let server: IdentityServer;
let owner: string, gina: string;
let branch: string, outside: string;

type Turn = { threadId: string; token: string };
type Listed = { id: string; name: string; yourAccess?: string; visibility?: unknown; defaultBot?: unknown };

const me = async (cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string };
const bots = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.bots as Listed[];
const status = async (cookie: string, method: string, path: string, body?: unknown) => (await server.answer(method, path, cookie, {}, body ?? {})).status;
const makeBot = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name }, "skill-authoring", "setup"))).body.bot as { id: string }).id;

async function launched(marker: string): Promise<Turn> {
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
  return { threadId: seen.cwd.split("/").pop()!, token: seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  branch = await makeBot("Caixa");
  outside = await makeBot("Cofre");
  const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Sul" })).body.unit as { id: string }).id;
  expect(await status(owner, "PUT", `/api/org/units/${unit}/people/${(await me(gina)).id}`, { role: "responsible" })).toBe(200);
  await server.restart((dataDir) => {
    const file = join(dataDir, "bots.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as { id: string; unitId?: string; defaultBot?: unknown }[] | { bots: { id: string; unitId?: string; defaultBot?: unknown }[] };
    for (const bot of Array.isArray(saved) ? saved : saved.bots) if (bot.id === branch || bot.defaultBot) bot.unitId = unit;
    writeFileSync(file, JSON.stringify(saved));
  });
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("the responsible of a group, on the screen's routes", () => {
  it("sees the bot of the group with its settings, and no other", async () => {
    const listed = await bots(gina);
    expect(listed.find((bot) => bot.id === branch)).toMatchObject({ yourAccess: "edit" });
    expect(listed.map((bot) => bot.id)).not.toContain(outside);
    expect(listed.find((bot) => bot.id === branch)).not.toHaveProperty("visibility");
  }, 30_000);

  it("configures it, and is refused outside the group", async () => {
    for (const [method, path, body] of [["GET", "memory"], ["GET", "skills"], ["GET", "system-prompt"], ["PATCH", "", { name: "Caixa 2", title: "Frente" }], ["PATCH", "", { memoryEnabled: false }]] as const) {
      const at = (id: string) => `/api/bots/${id}${path ? `/${path}` : ""}`;
      expect([path, await status(gina, method, at(branch), body)]).toEqual([path, 200]);
      expect([path, await status(gina, method, at(outside), body)]).not.toEqual([path, 200]);
    }
  }, 60_000);

  it("changes neither who may use it, nor whose it is, nor what takes trust", async () => {
    expect(await status(gina, "PUT", `/api/bots/${branch}/access`, { everyone: "chat", people: {} })).toBe(403);
    expect(await status(gina, "PUT", `/api/bots/${branch}/reports-to`, { person: null })).toBe(403);
    for (const patch of [{ visibility: ["x@example.test"] }, { approvalMode: "full" }, { computer: "vps" }]) {
      expect([Object.keys(patch)[0], await status(gina, "PATCH", `/api/bots/${branch}`, patch)]).toEqual([Object.keys(patch)[0], 403]);
    }
  }, 60_000);

  it("opens none of another person's conversations with it", async () => {
    const theirs = ((await server.answer("POST", `/api/bots/${branch}/tasks`, owner, {}, { title: "Só minha" })).body.task as { threadId: string }).threadId;
    expect(await status(gina, "GET", `/api/threads/${theirs}/messages`)).toBe(404);
  }, 30_000);

  it("never touches a person's own DmzBot, even one written into the group", async () => {
    const owners = (await bots(owner)).find((bot) => bot.defaultBot)!.id;
    expect((await bots(gina)).map((bot) => bot.id)).not.toContain(owners);
    expect(await status(gina, "DELETE", `/api/bots/${owners}`)).not.toBe(200);
  }, 30_000);
});

// Changing another bot from a conversation stays the department chief's, so the bot asked is the group's own one.
describe("the responsible, asking the bot itself", () => {
  async function selfChange(botId: string, marker: string) {
    expect(await status(owner, "PUT", `/api/bots/${botId}/access`, { everyone: "chat", people: {} })).toBe(200);
    const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, gina, {}, { title: "Ajustes" })).body.task as { threadId: string }).threadId;
    rmSync(dump, { force: true });
    rmSync(release, { force: true });
    expect(await status(gina, "POST", `/api/bots/${botId}/messages`, { text: marker, threadId })).toBeLessThan(300);
    const turn = await launched(marker);
    const made = await server.answer("POST", "/api/internal/profile-requests", undefined, { authorization: `Bearer ${turn.token}` },
      { fromBotId: botId, fromThreadId: turn.threadId, changes: { title: "Frente de caixa" }, reason: "Asked" });
    writeFileSync(release, "");
    return made;
  }

  it("has it change itself when it is of their group, and not when it is outside", async () => {
    expect((await selfChange(outside, "change the safe")).status).toBe(403);
    expect((await selfChange(branch, "change the till")).status).toBe(201);
  }, 120_000);
});

describe("the responsible removing a bot of the group", () => {
  it("may", async () => {
    expect(await status(gina, "DELETE", `/api/bots/${branch}`)).toBe(200);
    expect((await bots(owner)).map((bot) => bot.id)).not.toContain(branch);
  }, 30_000);
});
