// Proof of 2026-12-27-32, item 7. The app never offers to archive a conversation that is working (SidebarThreadRow,
// thread-tabs); the server's route, which scripts and the command line also use, takes it.
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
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

it("refuses to archive a working conversation, so what the bot does never lands out of sight", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Ada" }) as { bot: { id: string; threadId: string } };
  const state = async () => ((await ok("GET", "/api/bots")).bots as Array<{ id: string; unread?: boolean; tasks: Array<{ threadId: string; busy?: boolean; unread?: boolean; archivedAt?: number }> }>)
    .find((one) => one.id === bot.id)!;
  const thread = async () => (await state()).tasks.find((task) => task.threadId === bot.threadId)!;
  await ok("POST", `/api/bots/${bot.id}/messages`, { text: "Long job.", threadId: bot.threadId, sendId: randomUUID() });
  await expect.poll(async () => (await thread()).busy, { timeout: hostTimeout(20_000) }).toBe(true);

  const archived = await fixture.api!("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { archivedAt: Date.now() });
  expect(archived).toMatchObject({ status: 409, body: { error: "this task is running — stop it first", errorKey: "serverError.chat.busyDelete" } });
  expect((await thread()).archivedAt).toBeUndefined();
  writeFileSync(gate, "done");
  await expect.poll(async () => (await thread()).busy ?? false, { timeout: hostTimeout(20_000) }).toBe(false);
  await ok("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { archivedAt: Date.now() });
}, hostTimeout(90_000));

it("refuses to archive a working room conversation", async () => {
  rmSync(gate, { force: true });
  const { bot } = await ok("POST", "/api/bots", { name: "Grace" }) as { bot: { id: string } };
  const { group } = await ok("POST", "/api/groups", {
    name: "Room", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } },
  }) as { group: { id: string; threadId: string } };
  const working = async () => ((await ok("GET", "/api/bots")).groups as Array<{ id: string; working?: boolean }>).find((one) => one.id === group.id)!.working ?? false;
  await ok("POST", `/api/groups/${group.id}/messages`, { text: "Long job.", threadId: group.threadId });
  await expect.poll(working, { timeout: hostTimeout(20_000) }).toBe(true);

  const archived = await fixture.api!("PATCH", `/api/groups/${group.id}/tasks/${group.threadId}`, { archivedAt: Date.now() });
  expect(archived).toMatchObject({ status: 409, body: { error: "this task is running — stop it first", errorKey: "serverError.chat.busyDelete" } });
  writeFileSync(gate, "done");
  await expect.poll(working, { timeout: hostTimeout(20_000) }).toBe(false);
  await ok("PATCH", `/api/groups/${group.id}/tasks/${group.threadId}`, { archivedAt: Date.now() });
}, hostTimeout(90_000));
