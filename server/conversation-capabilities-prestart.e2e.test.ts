// A new conversation's engine is started ahead from the bot's last launch. When that launch was an open conversation's,
// made before the person turned something off, it is not a new conversation's: nothing starts until a launch has its list.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const dir = mkdtempSync(join(tmpdir(), "capabilities-prestart-")), launchesFile = join(dir, "launches.jsonl");
/** Conversations' engines only: a title or a sign-in check runs with no session. */
const launches = () => (existsSync(launchesFile) ? readFileSync(launchesFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [])
  .filter((launch: { argv: string[] }) => launch.argv.includes("--session-id")).length;
const pause = () => new Promise((resolve) => setTimeout(resolve, 3_000));
let server: IdentityServer, owner: string;

const api = async (method: string, path: string, body: unknown = {}): Promise<any> => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}`).toBeLessThan(300);
  return answer.body;
};

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_SESSION_IDLE_MS: "60000", DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_MCP_RECONNECT: join(dir, "relists.jsonl"), FAKE_CLAUDE_STARTUP_MS: "300" });
  owner = server.ownerCookie();
}, 120_000);
afterAll(async () => { await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

it("starts a new conversation ahead only from a launch with the same capabilities", async () => {
  const { bot } = await api("POST", "/api/bots", { name: "Early" });
  await api("PATCH", `/api/bots/${bot.id}`, { computer: "off" });
  const newThread = async () => (await api("POST", `/api/bots/${bot.id}/tasks`)).task.threadId as string;
  const say = async (threadId: string, text: string) => {
    await api("POST", `/api/bots/${bot.id}/messages`, { text, threadId });
    await expect.poll(async () => {
      const messages = (await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, owner)).body.messages as Array<{ role: string; text?: string; turnSucceeded?: boolean }>;
      return messages.slice(messages.findIndex((message) => message.role === "user" && message.text === text)).some((message) => message.turnSucceeded === true);
    }, { timeout: 30_000 }).toBe(true);
  };
  /** How many engines a conversation nobody wrote in yet started. */
  const startedAhead = async () => { const before = launches(); const threadId = await newThread(); await pause(); return { count: launches() - before, threadId }; };

  const open = await newThread();
  await pause();
  await say(open, "first");
  expect((await startedAhead()).count, "the same list starts ahead").toBe(1);

  await api("PATCH", `/api/bots/${bot.id}`, { toolsOff: ["pages", "files"] });
  await say(open, "second");
  const { count, threadId } = await startedAhead();
  expect(count, "the open conversation's launch still has them").toBe(0);

  await say(threadId, "third");
  expect((await startedAhead()).count, "that first cold start left a launch with the new list, Claude's own tools included").toBe(1);

  await api("PATCH", `/api/bots/${bot.id}`, { toolsOff: [], capabilityProfile: "chief" });
  const profiled = await startedAhead();
  expect(profiled.count, "the last launch has another list than the profile").toBe(0);
  await say(profiled.threadId, "fourth");
  expect((await startedAhead()).count, "a bot with a profile starts ahead too").toBe(1);
  await api("PATCH", "/api/capability-profiles/chief", { off: ["voice"] });
  expect((await startedAhead()).count, "the profile changed under it").toBe(0);
}, 180_000);
