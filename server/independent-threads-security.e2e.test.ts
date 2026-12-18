// Three security rules of a bot's independent conversations, on the server mode. The wider walk through them stays in
// independent-threads-api.test.ts, which runs on the local server.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

type Session = Awaited<ReturnType<typeof launchVerificationServer>>;

/** A server-mode fixture whose fake Claude holds every turn open and dumps each launch by model. */
async function launch(): Promise<Session> {
  const gated = (config: Record<string, any>, dataDir: string) => {
    const wrapper = join(dataDir, "gated-claude.mjs");
    const fake = pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href;
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      'import { join } from "node:path";',
      'const at = process.argv.indexOf("--model");',
      'const model = (at < 0 ? "probe" : process.argv[at + 1]).replace(/[^\\w-]/g, "_");',
      'process.env.FAKE_CLAUDE_MODE = "slow";',
      `process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = join(${JSON.stringify(dataDir)}, model + ".gate");`,
      `process.env.FAKE_CLAUDE_DUMP = join(${JSON.stringify(dataDir)}, model + ".json");`,
      `await import(${JSON.stringify(fake)});`,
    ].join("\n"), { mode: 0o700 });
    config.instances.claude.config.cli = wrapper;
  };
  return launchVerificationServer({ ...process.env, DMZ_TEST_APPROVAL_CLOCK: "1" },
    undefined, undefined, undefined, undefined, [], undefined, undefined, gated, { serverMode: true });
}

async function ok(api: NonNullable<Session["api"]>, method: string, path: string, body?: unknown): Promise<any> {
  const answer = await api(method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}

const claudeModels = async (session: Session): Promise<string[]> => (await ok(session.api!, "GET", "/api/instances"))
  .instances.find((instance: any) => instance.instanceId === "claude").models.options.map((model: any) => model.id);

const launched = async (session: Session, model: string) => {
  const file = join(session.info.dataDir, `${model.replace(/[^\w-]/g, "_")}.json`);
  await expect.poll(() => existsSync(file), { timeout: 20_000 }).toBe(true);
  return JSON.parse(readFileSync(file, "utf8"));
};

it("pins an approval answer to the displayed request", async () => {
  const session = await launch();
  const sockets: Socket[] = [];
  try {
    const models = await claudeModels(session);
    const api = session.api!;
    const { bot } = await ok(api, "POST", "/api/bots", { name: "Approval fixture", modelSelection: { instanceId: "claude", model: models[0] } });
    const threadA: string = bot.threadId;
    const threadB: string = (await ok(api, "POST", `/api/bots/${bot.id}/tasks`, { title: "Background B" })).task.threadId;
    const permission = async (threadId: string, model: string, id: string) => {
      await ok(api, "PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { approvalMode: "ask", modelSelection: { instanceId: "claude", model } });
      await ok(api, "POST", `/api/bots/${bot.id}/messages`, { threadId, text: "Hold for approval" });
      const socket = connect((await launched(session, model)).askSocket);
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
      const answers: any[] = [];
      createInterface({ input: socket }).on("line", (line) => answers.push(JSON.parse(line)));
      socket.write(`${JSON.stringify({ t: "ask", id, kind: "permission", tool: "Bash", input: { command: "ls -la ./dist" } })}\n`);
      await expect.poll(async () => (await ok(api, "GET", `/api/threads/${threadId}/messages?limit=50`)).messages
        .some((message: any) => message.card?.requestId === id && !message.card.answered), { timeout: 20_000 }).toBe(true);
      return answers;
    };
    const answersA = await permission(threadA, models[0]!, "approval-a");
    const answersB = await permission(threadB, models[1]!, "approval-b");

    const stale = await ok(api, "POST", `/api/threads/${threadA}/respond`, { requestId: "approval-b", behavior: "allow" });
    expect(stale.outcome).toBe("unavailable");
    expect(answersA).toEqual([]);
    expect(answersB).toEqual([]);
    const answered = await ok(api, "POST", `/api/threads/${threadB}/respond`, { requestId: "approval-b", behavior: "allow" });
    expect(answered.outcome).toBe("allowed-once");
    await expect.poll(() => answersB.some((answer) => answer.id === "approval-b")).toBe(true);
    expect(answersA).toEqual([]);
  } finally {
    for (const socket of sockets) socket.destroy();
    await session.close();
  }
}, 90_000);

it("lets a person who only chats change their thread's model, never the bot's default", async () => {
  const session = await launch();
  try {
    const models = await claudeModels(session);
    const api = session.api!;
    const { bot } = await ok(api, "POST", "/api/bots", { name: "Default fixture", modelSelection: { instanceId: "claude", model: models[0] } });
    await ok(api, "PATCH", `/api/bots/${bot.id}`, { visibility: "everyone" });
    const member = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "member" });
    const threadId: string = (await ok(member.api, "POST", `/api/bots/${bot.id}/tasks`, { title: "Mine" })).task.threadId;
    const mine = async () => (await ok(member.api, "GET", "/api/bots")).bots.find((candidate: any) => candidate.id === bot.id);
    const selection = { instanceId: "claude", model: models[1] };

    expect((await member.api("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection })).status).toBe(403);
    const refused = await member.api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: selection, updateBotDefault: true });
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    expect((await mine()).modelSelection.model).toBe(models[0]);
    expect((await mine()).tasks.find((task: any) => task.threadId === threadId)?.modelSelection.model).toBe(models[0]);
    await ok(member.api, "PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: selection });
    expect((await mine()).tasks.find((task: any) => task.threadId === threadId)?.modelSelection).toEqual(selection);
    expect((await mine()).modelSelection.model).toBe(models[0]);
  } finally {
    await session.close();
  }
}, 60_000);

it("refuses a blank replacement of a saved memory", async () => {
  const session = await launch();
  try {
    const models = await claudeModels(session);
    const api = session.api!;
    const { bot } = await ok(api, "POST", "/api/bots", { name: "Memory fixture", modelSelection: { instanceId: "claude", model: models[0] } });
    await ok(api, "POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "REVIEW_MEMORY_OWNER" });
    const token = (await launched(session, models[0]!)).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const internal = async (body: unknown) => (await fetch(`${session.info.url}/api/internal/memory`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body),
    })).status;
    const saved = async () => JSON.stringify(await ok(api, "GET", `/api/bots/${bot.id}/memory/mine/file?path=MEMORY.md`));

    expect(await internal({ action: "append", text: "A unique saved fact.", scope: "everywhere" })).toBe(200);
    const before = await saved();
    expect(before).toContain("A unique saved fact.");
    for (const text of ["", " \n\t "]) {
      expect(await internal({ action: "replace", oldText: "unique saved fact", text })).toBe(400);
      expect(await saved()).toBe(before);
    }
  } finally {
    await session.close();
  }
}, 60_000);
