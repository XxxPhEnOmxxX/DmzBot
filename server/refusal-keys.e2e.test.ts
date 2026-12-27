// 2026-12-27-23: the refusals a person meets in everyday actions carry a catalog key beside their English.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
const refused = async (method: string, path: string, body: unknown, status: number, error: string, errorKey: string, errorParams?: Record<string, unknown>) => {
  expect(await fixture.api!(method, path, body), `${method} ${path}`).toMatchObject({ status, body: { error, errorKey, ...(errorParams ? { errorParams } : {}) } });
};
const newBot = async (name: string) => (await ok("POST", "/api/bots", { name })).bot as { id: string; threadId: string };
const newRoom = async (name: string, botId: string) => (await ok("POST", "/api/groups", {
  name, memberIds: [botId], setup: { bulletin: "", defaultResponder: { kind: "member", botId } },
})).group as { id: string; threadId: string };

describe("refusals of forms", () => {
  it("names the folder, room and working folder problems", async () => {
    const bot = await newBot("Form");
    const room = await newRoom("Forms", bot.id);
    await refused("POST", `/api/bots/${bot.id}/projects`, { name: " " }, 400, "folder name must be between 1 and 80 characters", "serverError.folder.name");
    await refused("PATCH", `/api/groups/${room.id}`, { name: " " }, 400, "room name must not be empty", "serverError.room.nameEmpty");
    await refused("PATCH", `/api/groups/${room.id}`, { name: "x".repeat(101) }, 400, "room name must be at most 100 characters", "serverError.room.nameLength");
    await refused("POST", "/api/groups", { name: "x".repeat(101), memberIds: [bot.id] }, 400, "channel name must be at most 100 characters", "serverError.room.nameLength");
    await refused("PATCH", `/api/groups/${room.id}`, { bulletin: "x".repeat(12_001) }, 400, "bulletin must be at most 12000 characters", "serverError.room.bulletinLength");
    await refused("PATCH", `/api/bots/${bot.id}`, { cwd: "relative/path" }, 400, "working folder must be an absolute path", "serverError.cwd.notAbsolute");
    const missing = join(gate, "nope");
    await refused("PATCH", `/api/bots/${bot.id}`, { cwd: missing }, 400, `that folder doesn't exist: ${missing}`, "serverError.cwd.missing", { path: missing });
    await refused("DELETE", `/api/groups/${room.id}/tasks/${room.threadId}`, undefined, 400, "a channel keeps at least one task", "serverError.room.keepOne");
  }, hostTimeout(60_000));
});

describe("refusals while a bot is working", () => {
  it("says to stop first", async () => {
    rmSync(gate, { force: true });
    const bot = await newBot("Busy");
    const room = await newRoom("Busy room", (await newBot("Member")).id);
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: "Long job.", threadId: bot.threadId });
    await ok("POST", `/api/groups/${room.id}/messages`, { text: "Long job.", threadId: room.threadId });
    const working = async () => {
      const all = await ok("GET", "/api/bots");
      return [all.bots.find((one: any) => one.id === bot.id).busy, all.groups.find((one: any) => one.id === room.id).working];
    };
    await expect.poll(working, { timeout: hostTimeout(20_000) }).toEqual([true, true]);

    const running = "this task is running — stop it first";
    await refused("DELETE", `/api/bots/${bot.id}/tasks/${bot.threadId}`, undefined, 409, running, "serverError.chat.busyDelete");
    await refused("DELETE", `/api/groups/${room.id}/tasks/${room.threadId}`, undefined, 409, running, "serverError.chat.busyDelete");
    await refused("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "browser" }, 409, "Stop this thread before changing its computer destination.", "serverError.chat.busySurface");
    await refused("PATCH", `/api/bots/${bot.id}`, { memoryEnabled: false }, 409, "stop this bot's turn before changing its memory setting", "serverError.bot.busyMemory");
    await refused("PATCH", `/api/bots/${bot.id}`, { browser: false }, 409, "stop this bot's turn before changing its browser access", "serverError.bot.busyBrowser");
    await refused("PATCH", `/api/groups/${room.id}`, { bulletin: "new" }, 409, "this channel is working or waiting on you — finish that turn first", "serverError.room.busyOrWaiting");
    await refused("DELETE", `/api/groups/${room.id}`, undefined, 409, "this channel is working — stop that turn first", "serverError.room.busy");

    writeFileSync(gate, "done");
    await expect.poll(working, { timeout: hostTimeout(20_000) }).toEqual([false, false]);
  }, hostTimeout(90_000));
});
