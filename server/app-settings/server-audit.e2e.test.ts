// A setting changed by asking a bot, and its Undo, in the admin activity log (2026-12-17-20): the same rows the Settings
// window leaves for the same change, put down to the person who asked or who clicked.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Launch = { url: string; token: string; threadId: string };
type Row = { type: string; who: string; action?: string; target?: { kind: string; id?: string; name?: string }; changed?: string[]; before?: Record<string, unknown>; after?: Record<string, unknown> };

let server: IdentityServer;
let folder: string, release: string;
let owner: string, auditor: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-server-audit-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  auditor = server.cookieFor(["audit.view"]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" })).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function privately(cookie: string, text: string): Promise<Launch> {
  const { threadId } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title: "Alone" })).body.task as { threadId: string };
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token!, threadId };
}

const call = (launch: Launch, body: Record<string, unknown>) => fetch(`${launch.url}/api/internal/app-settings`, {
  method: "POST", headers: { authorization: `Bearer ${launch.token}`, "content-type": "application/json" }, body: JSON.stringify(body),
});
async function set(launch: Launch, id: string, value: unknown): Promise<void> {
  const res = await call(launch, { action: "set", id, value });
  expect(res.status, await res.text()).toBe(200);
}
async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await call(launch, { action: "places" })).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}
async function undoLast(cookie: string, launch: Launch): Promise<void> {
  const { messages } = (await server.answer("GET", `/api/threads/${launch.threadId}/messages`, cookie)).body as { messages: { card?: { requestId: string; appSettingRequest?: unknown } }[] };
  const card = messages.flatMap((line) => (line.card?.appSettingRequest ? [line.card] : [])).at(-1)!;
  const undone = await server.answer("POST", `/api/threads/${launch.threadId}/undo`, cookie, {}, { requestId: card.requestId });
  expect(undone.status, JSON.stringify(undone.body)).toBe(200);
}
/** Oldest first; a row is written once the change's response has gone out. */
async function rows(changed: string): Promise<Row[]> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const answer = await server.answer("GET", "/api/admin-activity?what=all", auditor);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return (answer.body.entries as Row[]).filter((row) => row.type === "admin" && row.changed?.includes(changed)).reverse();
}

describe("a setting changed through a bot, in the admin activity log", () => {
  it("is there when the Settings window makes the change", async () => {
    expect((await server.answer("PUT", "/api/config", owner, {}, { mcp: { callTimeoutMinutes: 7 } })).status).toBe(200);
    expect(await rows("mcp.callTimeoutMinutes")).toMatchObject([{ who: "Owner", action: "config.update", after: { "mcp.callTimeoutMinutes": 7 } }]);
  }, 60_000);

  it("is there when a bot changes the server's settings", async () => {
    const launch = await privately(owner, "change the room timeout");
    try {
      await set(launch, "rooms.turnTimeoutMinutes", 45);
      expect(await rows("rooms.turnTimeoutMinutes")).toMatchObject([{ who: "Owner", action: "config.update", target: { kind: "settings" }, after: { "rooms.turnTimeoutMinutes": 45 } }]);
    } finally { await settle(launch); }
  }, 90_000);

  it("is there when that change is undone", async () => {
    const launch = await privately(owner, "change the room timeout again");
    try {
      await set(launch, "rooms.turnTimeoutMinutes", 50);
      await undoLast(owner, launch);
      expect((await rows("rooms.turnTimeoutMinutes")).at(-1)).toMatchObject({ who: "Owner", action: "config.update", before: { "rooms.turnTimeoutMinutes": 50 }, after: { "rooms.turnTimeoutMinutes": 45 } });
    } finally { await settle(launch); }
  }, 90_000);

  it("is there when a bot changes a bot's settings, and when that is undone", async () => {
    const launch = await privately(owner, "park the direct messages");
    try {
      await set(launch, "bots.settings", { botId: bot.id, parkDirectMessages: true });
      await undoLast(owner, launch);
      expect(await rows("parkDirectMessages")).toMatchObject([
        { who: "Owner", action: "bot.update", target: { kind: "bot", id: bot.id, name: "Nova" }, after: { parkDirectMessages: true } },
        { who: "Owner", action: "bot.update", target: { kind: "bot", id: bot.id }, before: { parkDirectMessages: true } },
      ]);
    } finally { await settle(launch); }
  }, 90_000);

  it("never carries a saved key or an address's credentials, in either value, when set or undone", async () => {
    const secrets = ["sk-or-v1-audit-0123456789abcdef", "hunter2-old", "hunter2-new", "querykey-old", "querykey-new"];
    const [key, oldPass, newPass, oldQuery, newQuery] = secrets as [string, string, string, string, string];
    expect((await server.answer("PUT", "/api/config", owner, {}, { openrouter: { key } })).status).toBe(200);
    const launch = await privately(owner, "add an engine and an address");
    try {
      await set(launch, "engines", { kind: "openai-compat", name: "Router", url: "https://router.example.test/v1", keyFrom: "openrouterApiKey", models: ["fixture/one"] });
      await undoLast(owner, launch);
      await set(launch, "providers.xai.url", `https://ana:${oldPass}@example.test/v1?key=${oldQuery}`);
      await set(launch, "providers.xai.url", `https://ana:${newPass}@example.test/v1?key=${newQuery}`);
      await undoLast(owner, launch);
      const urls = await rows("xai.url");
      expect(urls.map((row) => row.action)).toEqual(["engine.update", "engine.update", "engine.update"]);
      for (const row of urls) expect(JSON.stringify(row.after)).toContain("https://[hidden]@example.test/v1?key=[hidden]");
      const all = (await server.answer("GET", "/api/admin-activity?what=engine", auditor)).body.entries as Row[];
      const engine = all.filter((row) => row.changed?.some((path) => path.startsWith("instances")));
      expect(engine.map((row) => row.who)).toEqual(["Owner", "Owner"]);
      expect(JSON.stringify(engine)).toContain("router.example.test");
      for (const secret of secrets) expect(JSON.stringify(all)).not.toContain(secret);
      // On disk too: the reader's answer is not what hides it.
      await server.restart((dataDir) => {
        const dir = join(dataDir, "admin-activity");
        const written = readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8")).join("");
        expect(written).toContain("xai.url");
        for (const secret of secrets) expect(written).not.toContain(secret);
      });
    } finally { rmSync(release, { force: true }); }
  }, 120_000);

  it("has no row for a change the server refused", async () => {
    const launch = await privately(owner, "try a wrong timeout");
    try {
      const before = (await rows("rooms.turnTimeoutMinutes")).length;
      expect((await call(launch, { action: "set", id: "rooms.turnTimeoutMinutes", value: -1 })).status).toBe(400);
      expect(await rows("rooms.turnTimeoutMinutes")).toHaveLength(before);
    } finally { await settle(launch); }
  }, 90_000);

  it("is there when a department a bot made goes to a Chief in charge of every department", async () => {
    const chief = ((await server.answer("GET", "/api/bots?messages=0", owner)).body.bots as { id: string; chiefOfStaff?: boolean; createdBy?: string; defaultBot?: unknown }[])
      .find((one) => !one.createdBy && !one.defaultBot)!;
    expect((await server.answer("PATCH", `/api/bots/${chief.id}`, owner, {}, { chiefOfStaff: true })).status).toBe(200);
    const launch = await privately(owner, "make a department");
    try {
      await set(launch, "bots.groups", { "Heron research": [bot.id] });
      expect(await rows("managedSections")).toMatchObject([{ who: "Owner", action: "bot.update", target: { kind: "bot", id: chief.id } }]);
    } finally { await settle(launch); }
  }, 90_000);

  it("leaves out what a person does with their own DmzBot, as the Settings window does", async () => {
    const own = ((await server.answer("GET", "/api/bots?messages=0", owner)).body.bots as { id: string; defaultBot?: { person?: string } }[]).find((one) => one.defaultBot?.person)!;
    expect(own, "the owner has a DmzBot of their own").toBeTruthy();
    const launch = await privately(owner, "change my own helper");
    try {
      await set(launch, "bots.settings", { botId: own.id, memoryUpkeep: false, parkDirectMessages: true });
      expect((await rows("parkDirectMessages")).filter((row) => row.target?.id === own.id)).toEqual([]);
    } finally { await settle(launch); }
  }, 90_000);
});
