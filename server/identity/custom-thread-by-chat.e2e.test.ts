// A conversation the person put on Custom approval is not moved off it by asking the bot to change the bot's
// approval mode (finding of 2026-12-14-26), on the real server; only the engine's plan is scripted.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Task = { threadId: string; approvalMode?: string };
type Bot = { id: string; threadId: string; approvalMode?: string; tasks?: Task[] };

describe("changing a bot's approval mode by chat", () => {
  let server: IdentityServer;
  let plans: string, plan: string, owner: string;

  beforeAll(async () => {
    plans = mkdtempSync(join(tmpdir(), "dmz-custom-thread-plan-"));
    plan = join(plans, "room-plan.json");
    server = await startIdentityServer({ FAKE_CLAUDE_ROOM_PLAN: plan });
    const fake = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
    await server.restart((dataDir) => {
      const path = join(dataDir, "config.json");
      const config = JSON.parse(readFileSync(path, "utf8"));
      config.instances.codex = { driver: "codex", displayName: "Codex", config: { cli: fake } };
      writeFileSync(path, JSON.stringify(config));
    });
    owner = server.ownerCookie();
  }, 180_000);
  afterAll(async () => { await server?.stop(); if (plans) await removeTempDir(plans); });

  const bot = async (id: string) => ((await server.answer("GET", "/api/bots", owner)).body.bots as Bot[]).find((one) => one.id === id)!;
  const answers = () => existsSync(`${plan}.evidence.jsonl`)
    ? readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean)
      .flatMap((line) => (JSON.parse(line) as { evidence?: Array<{ step?: unknown; response: { result: { content: Array<{ text: string }> } } }> }).evidence ?? [])
      .filter((entry) => entry.step).map((entry) => entry.response.result.content[0]!.text)
    : [];

  const newBot = async (name: string) => (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name }, "setup"))).body.bot as Bot;
  /** A conversation of the bot on Codex, the engine here that has Custom, moved to a level by the person. */
  const conversation = async (made: Bot, approvalMode: string) => {
    const task = (await server.answer("POST", `/api/bots/${made.id}/tasks`, owner, {}, { title: approvalMode })).body.task as Task;
    const instances = (await server.answer("GET", "/api/instances", owner)).body.instances as { instanceId: string; models: { default: string } }[];
    const codex = instances.find((instance) => instance.instanceId === "codex")!;
    const moved = await server.answer("PATCH", `/api/bots/${made.id}/tasks/${task.threadId}`, owner, {}, { modelSelection: { instanceId: "codex", model: codex.models.default } });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    await level(made, task, approvalMode);
    return task;
  };
  const level = async (made: Bot, task: Task, approvalMode: string) => {
    const set = await server.answer("PATCH", `/api/bots/${made.id}/tasks/${task.threadId}`, owner, {}, { approvalMode });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
  };
  const modeOf = async (made: Bot, task: Task) => (await bot(made.id)).tasks!.find((one) => one.threadId === task.threadId)!.approvalMode;
  /** Asks the bot, in its main conversation, to change its own approval mode; the tool's answer. */
  const ask = async (made: Bot, mode: string) => {
    const before = answers().length, mark = `[go-${before}]`;
    writeFileSync(plan, JSON.stringify({ [made.id]: { script: [
      { key: mark, match: [mark], steps: [{ tool: "app_settings", arguments: { action: "set", id: "bots.approvalModes", value: JSON.stringify({ botId: made.id, mode }) } }], reply: "Done." },
      { key: "plain", repeat: true, match: [], steps: [], reply: "Done." }] } }));
    const sent = await server.answer("POST", `/api/bots/${made.id}/messages`, owner, {}, { text: `Change your approval mode ${mark}`, threadId: made.threadId, sendId: randomUUID(), followUp: "queue" });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    await expect.poll(() => answers().length, { timeout: 60_000 }).toBe(before + 1);
    return answers()[before]!;
  };
  const undo = async (made: Bot) => {
    const card = ((await server.answer("GET", `/api/threads/${made.threadId}/messages`, owner)).body.messages as Array<{ card?: { requestId: string; appSettingRequest?: unknown } }>)
      .flatMap((line) => (line.card?.appSettingRequest ? [line.card] : [])).at(-1)!;
    return server.answer("POST", `/api/threads/${made.threadId}/undo`, owner, {}, { requestId: card.requestId });
  };

  it("leaves a conversation on Custom where it is, and says why", async () => {
    const made = await newBot("Ledger");
    const task = await conversation(made, "custom");
    expect((await bot(made.id)).approvalMode).not.toBe("custom");
    expect(await ask(made, "ask")).toMatch(/on Custom approval.*approval menu/s);
    expect(await modeOf(made, task)).toBe("custom");
  }, 150_000);

  it("undoes back to each conversation's own level", async () => {
    const made = await newBot("Mixed");
    const careful = await conversation(made, "ask");
    const was = (await bot(made.id)).approvalMode;
    expect(await ask(made, "auto")).toContain("Done");
    expect(await modeOf(made, careful)).toBe("auto");
    expect((await undo(made)).status).toBe(200);
    expect([(await bot(made.id)).approvalMode, await modeOf(made, careful)]).toEqual([was, "ask"]);
  }, 150_000);

  it("refuses to undo once the person has put a conversation on Custom", async () => {
    const made = await newBot("Later");
    expect(await ask(made, "ask")).toContain("Done");
    const later = await conversation(made, "custom");
    expect((await undo(made)).status).toBe(409);
    expect([(await bot(made.id)).approvalMode, await modeOf(made, later)]).toEqual(["ask", "custom"]);
  }, 150_000);
});
