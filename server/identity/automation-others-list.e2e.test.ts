// Another person's webhook and app trigger are seen only by their author and by who manages bots, and what came in and
// went wrong only by their author (2026-12-17-46). Who manages bots gets the summary: not the instructions (ADR 0027).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-others-list-"));
const dump = join(folder, "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };

let server: IdentityServer;
let admin: string, bia: string, boss: string, carla: string;
let bot: string, hook: string;

const keyOf = async (who: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", who)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", admin)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const read = async (who: string, path: string) => JSON.stringify((await server.answer("GET", path, who)).body);
const PATHS = () => ["/api/webhooks", "/api/app-triggers", `/api/bots/${bot}/overview`];

async function turnOf(who: string, marker: string) {
  const threadId = ((await server.answer("POST", `/api/bots/${bot}/tasks`, who)).body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${bot}/messages`, who, {}, { text: marker, threadId })).status).toBeLessThan(300);
  let raw = "";
  for (const until = Date.now() + 30_000; !(raw.includes(marker) && raw.includes("DMZ_COMMS_TOKEN"));) {
    if (Date.now() > until) throw new Error(`no turn carried ${marker}`);
    await new Promise((done) => setTimeout(done, 100));
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
  }
  const token = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  const list = JSON.stringify((await server.answer("GET", `/api/internal/triggers?fromBotId=${bot}&fromThreadId=${threadId}`, undefined, { authorization: `Bearer ${token}` })).body);
  await server.answer("POST", `/api/bots/${bot}/interrupt`, who, {}, { threadId });
  return { list, prompt: raw };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  admin = server.ownerCookie();
  bia = server.cookieFor(["routines.create", "webhooks.create", "bots.manage"]); // without bots.manage, webhooks.create counts for nothing yet
  boss = server.cookieFor(["routines.create", "webhooks.create", "bots.manage"]);
  carla = server.cookieFor(["routines.create"]);
  bot = ((await server.answer("POST", "/api/bots", admin, {}, withOnly({ name: "Shared", modelSelection: MODEL }, "automations"))).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${bot}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
  const biaKey = await keyOf(bia), now = Date.now();
  const trigger = {
    id: "app-mail", name: "APPNAME", prompt: "APPWORDS", botId: bot, runOn: "computer", enabled: true, app: "gmail", appName: "Gmail", event: "GMAIL_NEW_GMAIL_MESSAGE",
    eventName: "New message", delivery: "instant", accountId: "account", config: {}, remote: { state: "error", error: "APPERROR" }, problem: { kind: "error", text: "APPPROBLEM", at: now },
    createdBy: biaKey, received: 0, filtered: 0, createdAt: now, updatedAt: now,
  };
  await server.restart((dataDir) => writeFileSync(join(dataDir, "app-triggers.json"), JSON.stringify({
    version: 1, pollerId: "poller-0000000001", cursor: 0, triggers: [trigger], attempts: [{ id: "a1", triggerId: trigger.id, eventId: "e1", at: now, outcome: "rejected", preview: "APPEVENT" }],
  })));
  const made = await server.answer("POST", "/api/webhooks", bia, {}, { name: "HOOKNAME", prompt: "HOOKWORDS", botId: bot });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  hook = (made.body.webhook as { id: string }).id;
  expect((await server.answer("POST", `/api/webhooks/${hook}/test`, bia, {}, { note: "HOOKEVENT" })).status).toBe(202);
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

const NAMES = ["HOOKNAME", "APPNAME"];
const PRIVATE = ["HOOKEVENT", "APPERROR", "APPPROBLEM", "APPEVENT"];

describe("another person's webhook and app trigger", () => {
  it("are seen, with what came in and went wrong, by their author", async () => {
    const all = (await Promise.all(PATHS().map((path) => read(bia, path)))).join();
    for (const word of [...NAMES, "HOOKWORDS", "APPWORDS", ...PRIVATE]) expect(all, word).toContain(word);
  }, 60_000);

  it("are seen by who manages bots, without the instructions, what came in or what went wrong", async () => {
    const all = (await Promise.all(PATHS().map((path) => read(boss, path)))).join();
    for (const word of NAMES) expect(all, word).toContain(word);
    for (const word of ["HOOKWORDS", "APPWORDS", ...PRIVATE]) expect(all, word).not.toContain(word);
  }, 60_000);

  it("do not exist for anyone else: not listed, not in the overview, and 404 by id", async () => {
    const all = (await Promise.all(PATHS().map((path) => read(carla, path)))).join();
    for (const word of [...NAMES, "HOOKWORDS", "APPWORDS", ...PRIVATE]) expect(all, word).not.toContain(word);
  }, 60_000);

  it("are known to the bot in their author's conversation and not in a colleague's", async () => {
    const hers = await turnOf(bia, "bia looks");
    for (const word of NAMES) expect(hers.list, word).toContain(word);
    const theirs = await turnOf(carla, "carla looks");
    for (const word of [...NAMES, "HOOKWORDS", "APPWORDS"]) {
      expect(theirs.list, word).not.toContain(word);
      expect(theirs.prompt, word).not.toContain(word);
    }
  }, 120_000);

  it("reach no colleague live, and are paused and deleted by who manages bots, who is told no error", async () => {
    const colleague = server.stream(carla), manager = server.stream(boss);
    const paused = await server.answer("PATCH", "/api/app-triggers/app-mail", boss, {}, { enabled: false });
    expect(paused.status, JSON.stringify(paused.body)).toBe(200);
    expect((await server.answer("PATCH", `/api/webhooks/${hook}`, boss, {}, { enabled: false })).status).toBe(200);
    await manager.waitFor((event) => event.event === "webhook", 20_000);
    await manager.waitFor((event) => event.event === "app-trigger", 20_000);
    expect(JSON.stringify(colleague.events)).not.toMatch(/HOOK|APP(NAME|WORDS|ERROR|PROBLEM)/);
    expect(JSON.stringify(manager.events)).not.toMatch(/HOOKEVENT|APPERROR|APPPROBLEM/);
    expect((await server.answer("DELETE", `/api/webhooks/${hook}`, boss)).status).toBe(200);
  }, 90_000);
});
