// webhooks.create alone opens the automations (2026-12-13-12), and each one still takes edit on the bot it wakes.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-webhook-permission-"));
const dump = join(folder, "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };

let server: IdentityServer;
let owner: string, maker: string, member: string;
let mine: string, chatted: string, hidden: string;

const keyOf = async (who: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", who)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const listed = async () => ((await server.answer("GET", "/api/webhooks", owner)).body.webhooks as { botId: string; name: string }[]);
const make = (botId: string, who: string, name: string) => server.answer("POST", "/api/webhooks", who, {}, { name, prompt: `${name} instructions`, botId });

async function turnOf(who: string, botId: string, marker: string) {
  const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, who)).body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, who, {}, { text: marker, threadId })).status).toBeLessThan(300);
  let raw = "";
  for (const until = Date.now() + 30_000; !(raw.includes(marker) && raw.includes("DMZ_COMMS_TOKEN"));) {
    if (Date.now() > until) throw new Error(`no turn carried ${marker}`);
    await new Promise((done) => setTimeout(done, 100));
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
  }
  const token = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  return {
    webhook: (name: string) => server.answer("POST", "/api/internal/trigger-requests", undefined, { authorization: `Bearer ${token}` },
      { fromBotId: botId, fromThreadId: threadId, action: "create", kind: "webhook", webhook: { name, instructions: `${name} instructions` } }),
    stop: () => server.answer("POST", `/api/bots/${botId}/interrupt`, who, {}, { threadId }),
  };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  maker = server.cookieFor(["routines.create", "webhooks.create"]);
  // What the seeded Member profile holds, read from the database: it gets no webhooks.create.
  const seeded = server.database((db) => db.prepare("SELECT permission FROM profile_permissions WHERE profile_id = 'member'").all().map((row) => row.permission as Permission));
  expect(seeded).not.toContain("webhooks.create");
  member = server.cookieFor(seeded);
  const bot = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, modelSelection: MODEL }, "automations"))).body.bot as { id: string }).id;
  [mine, chatted, hidden] = [await bot("Mine"), await bot("Chatted"), await bot("Hidden")];
  const makerKey = await keyOf(maker), memberKey = await keyOf(member);
  const access = async (botId: string, people: Record<string, string>) =>
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "none", people })).status).toBe(200);
  await access(mine, { [makerKey]: "edit", [memberKey]: "edit" });
  await access(chatted, { [makerKey]: "chat" });
  await access(hidden, {});
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

describe("someone with webhooks.create and no bots.manage", () => {
  it("is shown the permission and opens the automations", async () => {
    const me = (await server.answer("GET", "/api/identity/me", maker)).body as { permissions: string[] };
    expect(me.permissions).toContain("webhooks.create");
    expect((await server.answer("GET", "/api/webhooks", maker)).status).toBe(200);
  });

  it("makes a webhook on a bot they edit, and none on one they only chat with or cannot see", async () => {
    const made = await make(mine, maker, "on-mine");
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await make(chatted, maker, "on-chatted")).status).toBe(403);
    expect((await make(hidden, maker, "on-hidden")).status).toBeGreaterThanOrEqual(400);
    expect((await listed()).map((hook) => hook.botId)).toEqual([mine]);
  }, 60_000);

  it("points their webhook at no bot they only chat with", async () => {
    const made = await make(mine, maker, "to-move");
    const id = (made.body.webhook as { id: string }).id;
    expect((await server.answer("PATCH", `/api/webhooks/${id}`, maker, {}, { botId: chatted })).status).toBe(403);
    expect((await listed()).find((hook) => hook.name === "to-move")!.botId).toBe(mine);
  }, 60_000);

  it("wires no app event to a bot they only chat with, and learns nothing of one they cannot see", async () => {
    const app = (botId: string) => server.answer("POST", "/api/app-triggers", maker, {}, { botId, name: "n", prompt: "p", app: "slack", event: "SLACK_X" });
    expect((await app(chatted)).status).toBe(403);
    expect((await app(hidden)).status).toBe(404);
    expect((await server.answer("GET", `/api/app-triggers/events?botId=${hidden}`, maker)).status).toBe(404);
    expect((await server.answer("GET", `/api/bots/${hidden}/bot-api`, maker)).status).toBeGreaterThanOrEqual(400);
  });

  it("is refused by the bot's tool in a conversation with a bot they only chat with", async () => {
    const turn = await turnOf(maker, chatted, "maker asks for a webhook");
    const answer = await turn.webhook("tool-on-chatted");
    await turn.stop();
    expect(answer.status, JSON.stringify(answer.body)).toBeGreaterThanOrEqual(400);
    expect((await listed()).map((hook) => hook.name)).not.toContain("tool-on-chatted");
  }, 90_000);

  it("makes one by the bot's tool on a bot they edit", async () => {
    const turn = await turnOf(maker, mine, "maker asks for one here");
    const answer = await turn.webhook("tool-on-mine");
    await turn.stop();
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  }, 90_000);
});

describe("the run of an automation", () => {
  it("makes no webhook by tool for an author without bots.manage", async () => {
    const id = ((await make(mine, maker, "run-asks-for-more")).body.webhook as { id: string }).id;
    rmSync(dump, { force: true });
    expect((await server.answer("POST", `/api/webhooks/${id}/test`, maker)).status).toBe(202);
    let raw = "";
    for (const until = Date.now() + 30_000; !(raw.includes("run-asks-for-more instructions") && raw.includes("DMZ_COMMS_TOKEN"));) {
      if (Date.now() > until) throw new Error("the run never started");
      await new Promise((done) => setTimeout(done, 100));
      raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    }
    const env = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env;
    const answer = await server.answer("POST", "/api/internal/trigger-requests", undefined, { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}` },
      { fromBotId: mine, fromThreadId: env.DMZ_THREAD_ID, action: "create", kind: "webhook", webhook: { name: "made-by-a-run", instructions: "x" } });
    expect(answer.status, JSON.stringify(answer.body)).toBe(403);
    expect(answer.body).toMatchObject({ code: "agent_permission", permission: "bots.manage" });
    expect((await listed()).map((hook) => hook.name)).not.toContain("made-by-a-run");
  }, 90_000);
});

describe("the seeded Member", () => {
  it("makes no webhook on screen, even on a bot they edit", async () => {
    expect((await make(mine, member, "by-member")).status).toBe(403);
  });

  it("makes none through the bot either: the turn is held to their profile", async () => {
    const turn = await turnOf(member, mine, "member asks for a webhook");
    const answer = await turn.webhook("tool-by-member");
    await turn.stop();
    expect(answer.status).toBe(403);
    expect(answer.body).toMatchObject({ code: "agent_permission", permission: "webhooks.create" });
  }, 90_000);
});
