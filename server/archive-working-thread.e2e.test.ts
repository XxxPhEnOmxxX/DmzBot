// Proof of 2026-12-27-32, item 7. The app never offers to archive a conversation that is working (SidebarThreadRow,
// thread-tabs); the server's route, which scripts and the command line also use, takes it.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

let fixture: VerificationServer;
let gate: string;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "slow" }, undefined, undefined, undefined, undefined, [], undefined, undefined, (config, dataDir) => {
    gate = join(dataDir, "finish.gate");
    for (const instance of Object.values(config.instances) as Array<{ environment?: Record<string, string> }>) {
      instance.environment = { ...instance.environment, FAKE_CLAUDE_SLOW_FINISH_GATE: gate };
    }
  });
}, hostTimeout(120_000));
afterAll(async () => { await fixture?.close(); });

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = await fixture.api!(method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body as any;
};

// `it.fails` marks a confirmed defect: swap for `it` when fixed.
it.fails("does not let what the bot does in a working conversation end up out of sight in the archive", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Ada" }) as { bot: { id: string; threadId: string } };
  const state = async () => ((await ok("GET", "/api/bots")).bots as Array<{ id: string; unread?: boolean; tasks: Array<{ threadId: string; busy?: boolean; unread?: boolean; archivedAt?: number }> }>)
    .find((one) => one.id === bot.id)!;
  const thread = async () => (await state()).tasks.find((task) => task.threadId === bot.threadId)!;
  await ok("POST", `/api/bots/${bot.id}/messages`, { text: "Long job.", threadId: bot.threadId, sendId: randomUUID() });
  await expect.poll(async () => (await thread()).busy, { timeout: hostTimeout(20_000) }).toBe(true);

  const archived = await fixture.api!("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { archivedAt: Date.now() });
  writeFileSync(gate, "done");
  await expect.poll(async () => (await thread()).busy ?? false, { timeout: hostTimeout(20_000) }).toBe(false);
  if (archived.status >= 400) return;
  // Accepted: then the reply must bring the conversation back, or at least count as something unread.
  const task = await thread();
  expect({ broughtBack: task.archivedAt === undefined, botUnread: Boolean((await state()).unread) })
    .not.toEqual({ broughtBack: false, botUnread: false });
}, hostTimeout(90_000));
