// The "Custom" approval level over HTTP in server mode (2026-12-17-11): it moves only for a person with bots.trust, with
// the checks of the desktop's private channel, and the change is in the admin activity log.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Shown = { id: string; threadId: string; approvalMode?: string; busy?: boolean; tasks?: { threadId: string; approvalMode?: string }[] };

let server: IdentityServer;
let admin: string, manager: string, member: string;
// While this file is missing, a turn of the fake Codex stays running.
const gates = mkdtempSync(join(tmpdir(), "dmz-custom-gate-"));
const gate = join(gates, "finish");

beforeAll(async () => {
  server = await startIdentityServer();
  const fake = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
  await server.restart((dataDir) => {
    const path = join(dataDir, "config.json");
    const config = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { instances: {} };
    config.instances.codex = { driver: "codex", displayName: "Codex", config: { cli: fake }, environment: { FAKE_CODEX_COMMAND: "sleep 600", FAKE_CODEX_COMMAND_GATE: gate } };
    writeFileSync(path, JSON.stringify(config));
  });
  admin = server.ownerCookie();
  manager = server.cookieFor(["bots.create", "bots.manage"]);
  member = server.cookieFor(["bots.create"]);
}, 90_000);

afterAll(async () => {
  writeFileSync(gate, "");
  await server?.stop();
  rmSync(gates, { recursive: true, force: true });
});

async function codexBot(name: string): Promise<Shown> {
  const instances = (await server.answer("GET", "/api/instances", admin)).body.instances as { instanceId: string; models: { default: string } }[];
  const codex = instances.find((instance) => instance.instanceId === "codex")!;
  const made = await server.answer("POST", "/api/bots", admin, {}, { name, modelSelection: { instanceId: "codex", model: codex.models.default } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const bot = made.body.bot as Shown;
  const shared = await server.answer("PUT", `/api/bots/${bot.id}/access`, admin, {}, { everyone: "chat", people: {} });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);
  return bot;
}

const shownBot = async (id: string) => ((await server.answer("GET", "/api/bots", admin)).body.bots as Shown[]).find((bot) => bot.id === id)!;
const threadLevel = async (id: string, threadId: string) => (await shownBot(id)).tasks?.find((task) => task.threadId === threadId)?.approvalMode;

const threadLevelFor = async (cookie: string, id: string, threadId: string) =>
  ((await server.answer("GET", "/api/bots", cookie)).body.bots as Shown[]).find((bot) => bot.id === id)!.tasks?.find((task) => task.threadId === threadId)?.approvalMode;

const LEAVE = "Needs a person allowed to change bots' trust.";

describe("the Custom approval level", () => {
  it("is a bot's only for who holds bots.trust, both into it and out of it, and is in the admin log", async () => {
    const bot = await codexBot("Bot level");
    const set = (cookie: string | undefined, approvalMode: string) => server.answer("PATCH", `/api/bots/${bot.id}`, cookie, {}, { approvalMode });
    expect((await set(undefined, "custom")).status).toBe(401);
    expect((await set(member, "custom")).status).toBe(403);
    expect((await set(manager, "custom")).status).toBe(403);
    expect((await set(admin, "custom")).status).toBe(200);
    expect((await shownBot(bot.id)).approvalMode).toBe("custom");
    expect((await set(manager, "ask"))).toMatchObject({ status: 403, body: { error: "Only a person allowed to change bots' trust can make this approval change" } });
    expect((await set(member, "ask")).status).toBe(403);
    expect((await shownBot(bot.id)).approvalMode).toBe("custom");
    expect((await set(admin, "ask")).status).toBe(200);
    const log = JSON.stringify((await server.answer("GET", "/api/admin-activity", admin)).body);
    expect(log).toContain('"approvalMode":"custom"');
  });

  it("is a conversation's only for who holds bots.trust, and is in the admin log", async () => {
    const bot = await codexBot("Thread level");
    const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, manager, {}, {});
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const threadId = (made.body.task as { threadId: string }).threadId;
    const set = (cookie: string, approvalMode: string) => server.answer("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, cookie, {}, { approvalMode });
    expect(await set(manager, "custom")).toMatchObject({ status: 403, body: { error: LEAVE } });
    // The manager's conversation is not the admin's to see, so the admin uses one of their own.
    expect((await set(admin, "custom")).status).toBe(404);
    const own = ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, admin, {}, {})).body.task as { threadId: string }).threadId;
    const mine = (approvalMode: string) => server.answer("PATCH", `/api/bots/${bot.id}/tasks/${own}`, admin, {}, { approvalMode });
    const entered = await mine("custom");
    expect(entered.status, JSON.stringify(entered.body)).toBe(200);
    expect(await threadLevel(bot.id, own)).toBe("custom");
    expect((await server.answer("PATCH", `/api/bots/${bot.id}/tasks/${own}`, manager, {}, { approvalMode: "ask" })).status).toBe(404);
    expect((await mine("ask")).status).toBe(200);
    expect(await threadLevel(bot.id, own)).toBe("ask");
    const rows = (await server.answer("GET", "/api/admin-activity", admin)).body;
    expect(JSON.stringify(rows)).toContain("Thread level");
  });

  it("is left by a model switch or applied to every conversation only for who holds bots.trust", async () => {
    const bot = await codexBot("Switch and all");
    const claude = ((await server.answer("GET", "/api/instances", admin)).body.instances as { instanceId: string; models: { default: string } }[]).find((instance) => instance.instanceId === "claude")!;
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, admin, {}, { approvalMode: "custom" })).status).toBe(200);
    const own = async (cookie: string) => ((await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, {})).body.task as { threadId: string }).threadId;
    const mine = await own(admin), theirs = await own(manager);
    const custom = async (cookie: string, threadId: string) => server.answer("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, cookie, {}, { approvalMode: "custom" });
    expect((await custom(admin, mine)).status).toBe(200);
    const change = { modelSelection: { instanceId: "claude", model: claude.models.default }, resetApprovalToAsk: true };
    const switchModel = (cookie: string, threadId: string) => server.answer("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, cookie, {}, change);
    // A new conversation starts on the bot's level, so the manager's is on Custom too.
    expect(await threadLevelFor(manager, bot.id, theirs)).toBe("custom");
    const refused = await switchModel(manager, theirs);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect(refused.body.error).toBe(LEAVE);
    const thread = (body: object) => server.answer("PATCH", `/api/bots/${bot.id}/tasks/${theirs}`, manager, {}, body);
    expect(await thread({ approvalMode: "ask" })).toMatchObject({ status: 403, body: { error: LEAVE } });
    expect(await thread({ refreshPermissions: true })).toMatchObject({ status: 403, body: { error: LEAVE } });
    expect(await threadLevelFor(manager, bot.id, theirs)).toBe("custom");
    const switched = await switchModel(admin, mine);
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    expect(await threadLevel(bot.id, mine)).toBe("ask");

    const all = (cookie: string) => server.answer("PATCH", `/api/bots/${bot.id}`, cookie, {}, { approvalMode: "ask", applyToAllThreads: true });
    // With the bot itself off Custom, what still holds a level on Custom is the manager's thread.
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, admin, {}, { approvalMode: "ask" })).status).toBe(200);
    expect(await all(manager)).toMatchObject({ status: 403, body: { error: "Only a person allowed to change bots' trust can take a thread off Custom" } });
    expect(await threadLevelFor(manager, bot.id, theirs)).toBe("custom");
    const applied = await all(admin);
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(await threadLevelFor(manager, bot.id, theirs)).toBe("ask");
  });

  it("stops the running turn when the bot leaves Custom for Ask, as on the desktop", async () => {
    const bot = await codexBot("Busy");
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, admin, {}, { approvalMode: "custom" })).status).toBe(200);
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, admin, {}, { text: "go", sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    await vi.waitFor(async () => expect((await shownBot(bot.id)).busy).toBe(true), { timeout: 30_000 });
    const left = await server.answer("PATCH", `/api/bots/${bot.id}`, admin, {}, { approvalMode: "ask" });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    await vi.waitFor(async () => expect((await shownBot(bot.id)).busy).toBeFalsy(), { timeout: 30_000 });
  }, 90_000);
});
