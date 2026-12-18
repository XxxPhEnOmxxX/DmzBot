// A search that is already running when a person loses a bot is answered without it, on a server. The search itself is
// held after it found the bot's line, so the access change cannot beat the search to it by luck.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, ana: string;
let anaKey: string;
let bot: { id: string; threadId: string };
let hold: string;

const hits = async () => (await server.answer("GET", "/api/search?q=Zebra", ana)).body.hits as { threadId: string }[];

beforeAll(async () => {
  const hook = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "hold-search-result.ts")).href;
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", NODE_OPTIONS: `--import ${hook}` });
  hold = join(dirname(server.dumpPath), "hold-search-result");
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  anaKey = ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === "person1@example.test")!.key;
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Payroll Zebra", visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  bot = made.body.bot as typeof bot;
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "none", people: { [anaKey]: "chat" } })).status).toBe(200);
  const task = await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, { title: "Ana's payroll" });
  expect(task.status, JSON.stringify(task.body)).toBeLessThan(300);
  const threadId = (task.body.task as { threadId: string }).threadId;
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { text: "Payroll Zebra bonus plan", threadId, sendId: randomUUID() })).status).toBeLessThan(300);
}, 120_000);
afterAll(async () => {
  rmSync(hold, { force: true });
  await server?.stop();
});

describe("a search that was running when a person lost the bot", () => {
  it("withdraws what it found, and is answered without the bot", async () => {
    await expect.poll(async () => (await hits()).length, { timeout: 30_000 }).toBeGreaterThan(0);
    let pending: Promise<{ status: number; body: Record<string, unknown> }> | undefined;
    try {
      writeFileSync(hold, "fixture only");
      let finished = false;
      pending = server.answer("GET", "/api/search?q=Zebra", ana).finally(() => { finished = true; });
      await expect.poll(() => existsSync(`${hold}.ready`), { timeout: 10_000 }).toBe(true);
      // The worker already found the line; only its delivery waits.
      expect(JSON.parse(readFileSync(`${hold}.ready`, "utf8")).length).toBeGreaterThan(0);
      expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "none", people: {} })).status).toBe(200);
      expect(finished).toBe(false);
      rmSync(hold);
      const answered = await pending;
      expect(answered.status).toBe(200);
      expect(answered.body.hits).toEqual([]);
    } finally {
      rmSync(hold, { force: true });
      rmSync(`${hold}.ready`, { force: true });
      await pending;
    }
  }, 60_000);
});
