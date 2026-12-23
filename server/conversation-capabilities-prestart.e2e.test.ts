// A new conversation's engine is started ahead from the bot's last launch. When that launch was an open conversation's,
// made before the person turned something off, it is not a new conversation's: nothing starts until a launch has its list.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { engineLaunches, engineReady } from "./testing/prestarted-engine.ts";

const dir = mkdtempSync(join(tmpdir(), "capabilities-prestart-")), launchesFile = join(dir, "launches.jsonl"), readyFile = join(dir, "ready");
const launches = () => engineLaunches(launchesFile);
const pause = () => new Promise((resolve) => setTimeout(resolve, 3_000));
let server: IdentityServer, owner: string;

const api = async (method: string, path: string, body: unknown = {}): Promise<any> => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}`).toBeLessThan(300);
  return answer.body;
};

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_SESSION_IDLE_MS: "60000", DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_READY: readyFile, FAKE_CLAUDE_MCP_RECONNECT: join(dir, "relists.jsonl"), FAKE_CLAUDE_STARTUP_MS: "300" });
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
  /** Opens a conversation nobody writes in, which starts one engine. */
  const startsOneAhead = async (why: string) => {
    const before = launches().length;
    await newThread();
    await expect.poll(() => launches().length, { timeout: 15_000, message: why }).toBeGreaterThan(before);
    await engineReady(readyFile, launches().at(-1)!.pid, () => api("GET", "/api/health"));
    expect(launches(), why).toHaveLength(before + 1);
  };
  /** Opens a conversation for which no engine may start, and gives it. */
  const startsNothing = async (why: string) => {
    const before = launches().length, threadId = await newThread();
    await pause();
    expect(launches(), why).toHaveLength(before);
    return threadId;
  };

  const open = await newThread();
  await pause();
  await say(open, "first");
  await startsOneAhead("the same list starts ahead");

  await api("PATCH", `/api/bots/${bot.id}`, { toolsOff: ["pages", "files"] });
  await say(open, "second");
  const cold = await startsNothing("the open conversation's launch still has them");

  await say(cold, "third");
  await startsOneAhead("that first cold start left a launch with the new list, Claude's own tools included");

  await api("PATCH", `/api/bots/${bot.id}`, { toolsOff: [], capabilityProfile: "chief" });
  const profiled = await startsNothing("the last launch has another list than the profile");
  await say(profiled, "fourth");
  await startsOneAhead("a bot with a profile starts ahead too");
  await api("PATCH", "/api/capability-profiles/chief", { off: ["voice"] });
  await startsNothing("the profile changed under it");
}, 180_000);
