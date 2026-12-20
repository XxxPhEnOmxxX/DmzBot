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

  it("leaves a conversation on Custom where it is", async () => {
    const made = (await server.answer("POST", "/api/bots", owner, {}, { name: "Ledger" })).body.bot as Bot;
    const task = (await server.answer("POST", `/api/bots/${made.id}/tasks`, owner, {}, { title: "Careful" })).body.task as Task;
    const instances = (await server.answer("GET", "/api/instances", owner)).body.instances as { instanceId: string; models: { default: string } }[];
    const codex = instances.find((instance) => instance.instanceId === "codex")!;
    const moved = await server.answer("PATCH", `/api/bots/${made.id}/tasks/${task.threadId}`, owner, {}, { modelSelection: { instanceId: "codex", model: codex.models.default } });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const custom = await server.answer("PATCH", `/api/bots/${made.id}/tasks/${task.threadId}`, owner, {}, { approvalMode: "custom" });
    expect(custom.status, JSON.stringify(custom.body)).toBe(200);
    const mine = async () => (await bot(made.id)).tasks!.find((one) => one.threadId === task.threadId)!.approvalMode;
    expect(await mine()).toBe("custom");
    expect((await bot(made.id)).approvalMode).not.toBe("custom");

    const before = answers().length;
    writeFileSync(plan, JSON.stringify({ [made.id]: { script: [
      { key: "go", match: ["[go]"], steps: [{ tool: "app_settings", arguments: { action: "set", id: "bots.approvalModes", value: JSON.stringify({ botId: made.id, mode: "full" }) } }], reply: "Done." },
      { key: "plain", repeat: true, match: [], steps: [], reply: "Done." }] } }));
    const sent = await server.answer("POST", `/api/bots/${made.id}/messages`, owner, {}, { text: "Give yourself full access [go]", threadId: made.threadId, sendId: randomUUID(), followUp: "queue" });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    await expect.poll(() => answers().length, { timeout: 60_000 }).toBe(before + 1);
    const after = await mine();
    const card = ((await server.answer("GET", `/api/threads/${made.threadId}/messages`, owner)).body.messages as Array<{ card?: { requestId: string; appSettingRequest?: unknown } }>)
      .flatMap((line) => (line.card?.appSettingRequest ? [line.card] : [])).at(-1);
    const undone = card && await server.answer("POST", `/api/threads/${made.threadId}/undo`, owner, {}, { requestId: card.requestId });
    console.log("tool:", answers()[before], "| thread after set:", after, "| undo:", undone?.status, "| thread after undo:", await mine(), "| bot after undo:", (await bot(made.id)).approvalMode);

    expect([after, await mine()]).toEqual(["custom", "custom"]);
  }, 150_000);
});
