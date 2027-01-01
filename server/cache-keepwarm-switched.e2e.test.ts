// A keep-warm request repeats the last turn's tools. After something is turned on or off for the bot, the next turn goes
// with others, so what that request would keep warm is never read again (2026-12-29-12).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import type { WireBot } from "../shared/wire.ts";
import { withOnly } from "./testing/bot-with-everything.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const PING_MS = 15_000;

it("sends no keep-warm request with the tools a bot had before they were switched", async () => {
  const fixture = await launchVerificationServer({ ...process.env, DMZ_TEST_KEEPWARM_CLOCK: "1", DMZ_TEST_KEEPWARM_PING_MS: String(PING_MS), FAKE_CLAUDE_CONTEXT_TOKENS: "100000" }, undefined, undefined, undefined, { scripted: true }, []);
  const { url, dataDir } = fixture.info;
  const control = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env });
  const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!);
    const result = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result as T;
  };
  try {
    const make = async (name: string) => {
      // The bot has what the case switches: the web.
      const made = (await api<{ bot: { id: string; threadId: string } }>("POST", "/api/bots", withOnly({ name }, "web"))).bot, bot = { id: made.id, activeTaskId: made.threadId };
      await api("PATCH", `/api/bots/${bot.id}`, { cacheKeepWarm: true });
      return bot;
    };
    const switched = await make("Switched"), same = await make("Untouched"), back = await make("Switched back");
    const status = async (bot: typeof switched) => (await api<{ bots: WireBot[] }>("GET", "/api/bots?messages=0"))
      .bots.find((one) => one.id === bot.id)?.tasks?.find((task) => task.threadId === bot.activeTaskId)?.cacheKeepWarm;
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify(Object.fromEntries([switched, same, back].map((bot) => [bot.id, { reply: "Hello." }]))));
    for (const bot of [same, back, switched]) {
      await control("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Hello.");
      expect(await control("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).toMatchObject({ status: "settled" });
      await expect.poll(() => status(bot), { timeout: 5_000 }).toMatchObject({ state: "warm", nextPingAt: expect.any(Number) });
    }
    expect(await status(switched), "no request yet").not.toHaveProperty("last");
    const at = Date.now();
    await api("PATCH", `/api/bots/${switched.id}`, { toolsOff: ["web"] });
    await api("PATCH", `/api/bots/${back.id}`, { toolsOff: ["web"] });
    await api("PATCH", `/api/bots/${back.id}`, { toolsOff: [] });
    for (const bot of [same, back]) await expect.poll(async () => (await status(bot))?.last?.at ?? 0, { timeout: 2 * PING_MS }).toBeGreaterThan(at);
    await expect.poll(() => status(switched), { timeout: 2 * PING_MS }).toMatchObject({ state: "stopped", stopped: "what the bot can do was changed" });
    expect(await status(switched)).not.toHaveProperty("last");
  } finally {
    await fixture.close();
  }
}, 150_000);
