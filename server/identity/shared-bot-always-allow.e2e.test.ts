// "Always allow" on a shared bot, on the real server (2026-12-27-36): the list is the bot's, so only who can edit the bot
// adds to it; who can only chat with it allows once.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { releaseMcpServersIn } from "../testing/mcp-release.ts";

type Bot = { id: string; threadId: string; alwaysAllow?: string[] };
type Line = { card?: { requestId?: string; allowKey?: string; commandAllowlist?: unknown; answered?: unknown } };

const answers = join(mkdtempSync(join(tmpdir(), "dmz-shared-allow-")), "answers.jsonl");
const logged = () => (existsSync(answers) ? readFileSync(answers, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { answer: { behavior: string } }) : []);
let server: IdentityServer;
let notes: FakeHttpMcp;
let owner: string, ana: string;
let botId: string;

beforeAll(async () => {
  notes = await startFakeHttpMcp();
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/loopback-fakes-hooks.mjs", import.meta.url).href}`, DMZ_TEST_FAKE_PORTS: new URL(notes.url).port,
    FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_PERMISSION_LOG: answers,
    FAKE_CLAUDE_PERMISSION_ASKS: JSON.stringify([{ tool_name: "mcp__notes__read", input: {} }, { tool_name: "Bash", input: { command: "git status" } }]),
  });
  owner = server.ownerCookie();
  // Trusted to approve, but only chats with the bot.
  ana = server.cookieFor(["bots.trust"]);
  const added = await server.answer("POST", "/api/mcp/servers", owner, {}, { name: "notes", url: notes.url, type: "http" });
  expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
  expect((await server.answer("PATCH", "/api/mcp/servers/notes", owner, {}, { enabled: true })).status).toBeLessThan(300);
  server.database((db) => releaseMcpServersIn(db, ["notes"]));
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Vera", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  botId = (made.body.bot as { id: string }).id;
  const patched = await server.answer("PATCH", `/api/bots/${botId}`, owner, {}, { approvalMode: "ask", mcpServers: ["notes"] });
  expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 180_000);
afterAll(async () => { await server?.stop(); await notes?.close(); rmSync(dirname(answers), { recursive: true, force: true }); });

const botFor = async (who: string) => ((await server.answer("GET", "/api/bots", who)).body.bots as Bot[]).find((bot) => bot.id === botId)!;
const rules = async () => (await server.answer("GET", `/api/bots/${botId}/command-allowlist`, owner)).body.rules as unknown[];

async function nextCard(who: string, threadId: string) {
  let card: Line["card"];
  await expect.poll(async () => (card = ((await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body.messages as Line[])
    .find((line) => line.card?.requestId && !line.card.answered)?.card), { timeout: 30_000, message: server.output().slice(-2000) }).toBeDefined();
  return card!;
}

/** `who` says yes "always" to both cards of one turn of theirs, as the web app does. */
async function allowBothAlways(who: string, threadId: string) {
  const before = logged().length;
  const sent = await server.answer("POST", `/api/bots/${botId}/messages`, who, {}, { threadId, text: "go" });
  expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
  const tool = await nextCard(who, threadId);
  expect(tool.allowKey).toMatch(/^provider-tool:/);
  const saved = await server.answer("POST", `/api/bots/${botId}/always-allow`, who, {}, { threadId, allowKey: tool.allowKey });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const first = await server.answer("POST", `/api/threads/${threadId}/respond`, who, {}, { requestId: tool.requestId, behavior: "allow" });
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  const command = await nextCard(who, threadId);
  expect(command.commandAllowlist).toBeDefined();
  const second = await server.answer("POST", `/api/threads/${threadId}/respond`, who, {}, { requestId: command.requestId, behavior: "allow", rememberCommand: true });
  expect(second.status, JSON.stringify(second.body)).toBe(200);
  await expect.poll(() => logged().length, { timeout: 30_000 }).toBe(before + 2);
  expect(logged().slice(before).map((line) => line.answer.behavior)).toEqual(["allow", "allow"]);
  return tool.allowKey!;
}

describe("Always allow on a shared bot", () => {
  it("allows once, and saves nothing on the bot, for someone who can only chat with it", async () => {
    const opened = await server.answer("POST", `/api/bots/${botId}/tasks`, ana, {}, {});
    expect(opened.status, JSON.stringify(opened.body)).toBeLessThan(300);
    const key = await allowBothAlways(ana, (opened.body.task as { threadId: string }).threadId);
    expect((await botFor(owner)).alwaysAllow ?? []).not.toContain(key);
    expect(await rules()).toEqual([]);
    const direct = await server.answer("POST", `/api/bots/${botId}/command-allowlist`, ana, {}, { command: "git status", cwd: "/tmp", providerInstanceId: "claude" });
    expect(direct.status, JSON.stringify(direct.body)).toBe(403);
    expect(await rules()).toEqual([]);
  }, 180_000);

  it("saves both for someone who can edit it", async () => {
    const opened = await server.answer("POST", `/api/bots/${botId}/tasks`, owner, {}, {});
    expect(opened.status, JSON.stringify(opened.body)).toBeLessThan(300);
    const key = await allowBothAlways(owner, (opened.body.task as { threadId: string }).threadId);
    expect((await botFor(owner)).alwaysAllow).toContain(key);
    expect(await rules()).toHaveLength(1);
  }, 180_000);
});
