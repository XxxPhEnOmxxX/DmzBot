// The lifecycle of a bot's independent conversations, on the server mode (2026-12-18-02, group B). The local walk is
// independent-threads-api.test.ts; the three security rules are independent-threads-security.e2e.test.ts.
// Adaptations to the server's design: the agent's working folder follows the audience (ADR 0011 §2.4), so a test reads
// it from what the fake engine recorded instead of building the path; and the app's own same-origin settings action
// has no server counterpart, the gate of ADR 0010 decides who may change an approval mode.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ask, claudeModels, internal, launchGated, launched, ok, release, type Session } from "./testing/independent-fixture.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

let session: Session;
let models: string[];
const sockets: Socket[] = [];
const api = (method: string, path: string, body?: unknown) => session.api!(method, path, body);
const bots = async () => (await ok(session.api!, "GET", "/api/bots")).bots as any[];
const botState = async (id: string) => (await bots()).find((bot) => bot.id === id);
const taskState = async (botId: string, threadId: string) => (await botState(botId))?.tasks.find((task: any) => task.threadId === threadId);
const create = async (name: string, model: string) => (await ok(session.api!, "POST", "/api/bots", { name, modelSelection: { instanceId: "claude", model } })).bot;
const send = (botId: string, threadId: string, text: string) => ok(session.api!, "POST", `/api/bots/${botId}/messages`, { threadId, text });
const settled = (botId: string, threadId: string, timeout = 15_000) =>
  expect.poll(async () => (await taskState(botId, threadId))?.busy, { timeout }).toBe(false);
const tokenOf = (dump: any): string => dump.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;

beforeEach(async () => {
  session = await launchGated();
  models = await claudeModels(session);
}, 90_000);
afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  await session?.close();
  sockets.length = 0;
});

describe("a bot's conversations through the server", () => {
  it("replaces the final worked thread with blank context but refuses to delete it while running", async () => {
    const bot = await create("Last thread fixture", models[0]!);
    const botId: string = bot.id;
    const threadId: string = bot.threadId;
    await send(botId, threadId, "LAST_THREAD_WORK");
    const run = await launched(session, models[0]!);
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(409);
    release(session, models[0]!);
    await settled(botId, threadId);
    const before = await botState(botId);
    expect(before.tasks).toHaveLength(1);
    expect(before.messages.some((message: any) => message.role === "user" && message.text === "LAST_THREAD_WORK")).toBe(true);
    // The folder follows the audience (ADR 0011 §2.4): the one the engine really ran in is where project files live.
    const folder = run.env.DMZ_FIXTURE_CWD as string;
    expect(realpathSync(folder)).toBe(folder);
    expect(folder.startsWith(realpathSync(join(session.info.dataDir, "task-workspaces", botId)))).toBe(true);
    const artifact = join(folder, "result.txt");
    writeFileSync(artifact, "Retain generated project files");

    const deleted = await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`);
    expect(deleted.status).toBe(200);
    const fresh = deleted.body.bot;
    expect(fresh.tasks).toHaveLength(1);
    expect(fresh.threadId).not.toBe(threadId);
    // The fresh thread is the bot's main thread, which shows as Main until a person names it.
    expect(fresh.tasks[0]).toMatchObject({ threadId: fresh.threadId, title: "Main", busy: false });
    expect(fresh.messages).toEqual([]);
    expect(fresh.modelSelection).toEqual(before.modelSelection);
    expect(readFileSync(artifact, "utf8")).toBe("Retain generated project files");
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(404);
    const loaded = await botState(botId);
    expect(loaded.threadId).toBe(fresh.threadId);
    expect(loaded.messages).toEqual([]);
    await send(botId, fresh.threadId, "NEW_THREAD_WORK");
    release(session, models[0]!);
    await settled(botId, fresh.threadId);
    const messages = (await botState(botId)).messages;
    expect(messages.some((message: any) => message.text === "NEW_THREAD_WORK")).toBe(true);
    expect(messages.some((message: any) => message.text === "LAST_THREAD_WORK")).toBe(false);
  }, 60_000);

  it("caps new titles at 80 characters, refuses blank memory replacements, and retains project files after deletion", async () => {
    const bot = await create("Release review fixture", models[0]!);
    const botId: string = bot.id;
    const task = await api("POST", `/api/bots/${botId}/tasks`, { title: `  ${"t".repeat(120)}  ` });
    expect(task.status).toBe(201);
    expect(task.body.task.title).toBe("t".repeat(80));
    const threadId: string = task.body.task.threadId;
    await send(botId, threadId, "REVIEW_MEMORY_OWNER");
    const run = await launched(session, models[0]!);
    const token = tokenOf(run);
    const memory = async () => (await ok(session.api!, "GET", `/api/bots/${botId}/memory/mine/file?path=MEMORY.md`)) as any;
    expect((await internal(session, token, "POST", "/api/internal/memory", { action: "append", text: "A unique saved fact.", scope: "everywhere" })).status).toBe(200);
    const saved = JSON.stringify(await memory());
    expect(saved).toContain("A unique saved fact.");
    expect(saved).toContain("t".repeat(60));
    for (const text of ["", " \n\t "]) {
      expect((await internal(session, token, "POST", "/api/internal/memory", { action: "replace", oldText: "unique saved fact", text })).status).toBe(400);
      expect(JSON.stringify(await memory())).toBe(saved);
    }
    const project = join(run.env.DMZ_FIXTURE_CWD as string, "result.txt");
    writeFileSync(project, "Generated project files are retained.");
    await ok(session.api!, "POST", `/api/bots/${botId}/interrupt`, { threadId });
    await settled(botId, threadId, 10_000);
    expect((await api("DELETE", `/api/bots/${botId}/tasks/${threadId}`)).status).toBe(200);
    expect((await api("DELETE", `/api/bots/${botId}`)).status).toBe(200);
    expect(readFileSync(project, "utf8")).toBe("Generated project files are retained.");
  }, 60_000);

  it("shows a background thread waiting on the person only to the person who owns it", async () => {
    const bot = await create("Background approval fixture", models[0]!);
    const botId: string = bot.id;
    const threadA: string = bot.threadId;
    await ok(session.api!, "PATCH", `/api/bots/${botId}`, { visibility: "everyone" });
    await ok(session.api!, "PATCH", `/api/bots/${botId}/tasks/${threadA}`, { approvalMode: "ask" });
    await send(botId, threadA, "Hold thread A for approval");
    await ask(session, sockets, models[0]!, "bg-approval-a");
    const threadB: string = (await ok(session.api!, "POST", `/api/bots/${botId}/tasks`, { title: "Background B" })).task.threadId;
    await ok(session.api!, "PATCH", `/api/bots/${botId}/tasks/${threadB}`, { approvalMode: "ask", modelSelection: { instanceId: "claude", model: models[1] } });
    await send(botId, threadB, "Hold thread B for approval");
    const answersB = await ask(session, sockets, models[1]!, "bg-approval-b");
    await expect.poll(async () => (await botState(botId)).tasks.filter((task: any) => task.activity === "waiting-on-you").length, { timeout: 20_000 }).toBe(2);
    await ok(session.api!, "POST", `/api/bots/${botId}/tasks/${threadA}`, {});

    const fleet = await botState(botId);
    expect(fleet.threadId).toBe(threadA);
    expect(fleet.tasks.find((task: any) => task.threadId === threadB)?.activity).toBe("waiting-on-you");
    expect(fleet.messages.some((message: any) => message.card?.requestId === "bg-approval-b")).toBe(false);
    const background = await ok(session.api!, "GET", `/api/threads/${threadB}/messages?limit=50`);
    expect(background.messages.some((message: any) => message.card?.requestId === "bg-approval-b" && !message.card.answered)).toBe(true);

    // Someone else who may use the bot never sees the owner's conversations wait on them, nor reads them.
    const other = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "member" });
    const theirs = (await ok(other.api, "GET", "/api/bots?messages=50")).bots.find((candidate: any) => candidate.id === botId);
    const seen = (theirs?.tasks ?? []).filter((task: any) => [threadA, threadB].includes(task.threadId));
    expect(seen).toEqual([]);
    expect((await other.api("GET", `/api/threads/${threadB}/messages?limit=50`)).status).toBeGreaterThanOrEqual(403);
    expect((await other.api("POST", `/api/threads/${threadB}/respond`, { requestId: "bg-approval-b", behavior: "allow" })).body?.outcome).not.toBe("allowed-once");
    expect(answersB).toEqual([]);
    expect((await taskState(botId, threadB)).activity).toBe("waiting-on-you");

    for (const thread of [threadA, threadB]) await ok(session.api!, "POST", `/api/bots/${botId}/interrupt`, { threadId: thread });
  }, 90_000);

  it("keeps A and B independent across selection, models, approvals, and stopping A", async () => {
    const bot = await create("Independent fixture", models[0]!);
    const botId: string = bot.id;
    const taskA: string = bot.threadId;
    await ok(session.api!, "PATCH", `/api/bots/${botId}/tasks/${taskA}`, { approvalMode: "ask" });
    await send(botId, taskA, "ONLY_A");
    const launchedA = await launched(session, models[0]!);

    const taskB: string = (await ok(session.api!, "POST", `/api/bots/${botId}/tasks`, { title: "Independent B" })).task.threadId;
    await ok(session.api!, "PATCH", `/api/bots/${botId}/tasks/${taskB}`, { modelSelection: { instanceId: "claude", model: models[1] } });
    // Adaptation: the local test sees 409 for an approval mode set from outside the app. The server has no origin check;
    // the gate of ADR 0010 decides by who asks, so another person is refused (404, the conversation is not theirs) and
    // the owner is let through.
    await ok(session.api!, "PATCH", `/api/bots/${botId}`, { visibility: "everyone" });
    const chatter = seedFixturePerson(session.info.dataDir, session.info.url, { profile: "member" });
    const theirThread: string = (await ok(chatter.api, "POST", `/api/bots/${botId}/tasks`, { title: "Theirs" })).task.threadId;
    const refused = await chatter.api("PATCH", `/api/bots/${botId}/tasks/${taskB}`, { approvalMode: "auto" });
    expect(refused.status, JSON.stringify(refused.body)).toBe(404);
    const own = await chatter.api("PATCH", `/api/bots/${botId}/tasks/${theirThread}`, { approvalMode: "auto" });
    // The person who chats may set the mode of their own conversation (200), never one of the owner's (404 above).
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect((await taskState(botId, taskB)).approvalMode).not.toBe("auto");
    expect(theirThread).not.toBe(taskB);
    await ok(session.api!, "PATCH", `/api/bots/${botId}/tasks/${taskB}`, { approvalMode: "auto" });
    await send(botId, taskB, "ONLY_B");
    const launchedB = await launched(session, models[1]!);
    expect(launchedA.pid).not.toBe(launchedB.pid);
    expect(launchedA.argv[launchedA.argv.indexOf("--model") + 1]).toBe(models[0]);
    expect(launchedB.argv[launchedB.argv.indexOf("--model") + 1]).toBe(models[1]);
    expect(launchedA.argv[launchedA.argv.indexOf("--permission-mode") + 1]).toBe("default");
    expect(launchedB.argv[launchedB.argv.indexOf("--permission-mode") + 1]).toBe("auto");
    expect(launchedA.env.DMZ_FIXTURE_CWD).not.toBe(launchedB.env.DMZ_FIXTURE_CWD);
    for (const [run, thread] of [[launchedA, taskA], [launchedB, taskB]] as const) {
      expect(run.env.DMZ_FIXTURE_CWD.startsWith(realpathSync(join(session.info.dataDir, "task-workspaces", botId)))).toBe(true);
      expect(run.env.DMZ_FIXTURE_CWD).toContain(thread);
    }

    const tokenA = tokenOf(launchedA);
    const tokenB = tokenOf(launchedB);
    expect(tokenA).not.toBe(tokenB);
    const memoryPath = `/api/internal/memory`;
    const appended = await Promise.all([
      internal(session, tokenA, "POST", memoryPath, { botId, threadId: taskA, action: "append", text: "A remembers apples.", scope: "everywhere" }),
      internal(session, tokenB, "POST", memoryPath, { botId, threadId: taskB, action: "append", text: "B remembers berries.", scope: "everywhere" }),
    ]);
    expect(appended.map((result) => result.status)).toEqual([200, 200]);
    const mine = async (id: string) => JSON.stringify(await ok(session.api!, "GET", `/api/bots/${id}/memory/mine/file?path=MEMORY.md`));
    const memory = await mine(botId);
    expect(memory).toContain("A remembers apples.");
    expect(memory).toContain("B remembers berries.");
    expect((await internal(session, tokenA, "POST", memoryPath, { action: "replace", oldText: "A remembers apples.", text: "A remembers apricots." })).status).toBe(200);
    expect((await internal(session, tokenB, "POST", memoryPath, { action: "replace", oldText: "A remembers apples.", text: "stale overwrite" })).status).toBe(409);
    const foreign = await create("Foreign memory owner", models[0]!);
    expect((await internal(session, tokenA, "POST", memoryPath, { botId: foreign.id, action: "append", text: "foreign write" })).status).toBe(403);
    expect((await internal(session, tokenA, "POST", memoryPath, { botId, threadId: taskB, action: "append", text: "wrong conversation" })).status).toBe(403);
    expect(await mine(foreign.id)).not.toContain("foreign write");

    await ok(session.api!, "POST", `/api/bots/${botId}/tasks/${taskA}`, {});
    await ok(session.api!, "POST", `/api/bots/${botId}/tasks/${taskB}`, {});
    expect((await botState(botId)).tasks.filter((task: any) => task.busy)).toHaveLength(2);
    const changeBusy = await api("PATCH", `/api/bots/${botId}/tasks/${taskA}`, { modelSelection: { instanceId: "claude", model: models[1] } });
    expect(changeBusy.status).toBe(409);

    const answerA = await ask(session, sockets, models[0]!, "approval-a");
    await expect.poll(async () => (await taskState(botId, taskA))?.activity, { timeout: 20_000 }).toBe("waiting-on-you");
    expect((await taskState(botId, taskB)).activity).toBe("working");
    await ok(session.api!, "POST", `/api/bots/${botId}/respond`, { threadId: taskA, requestId: "approval-a", behavior: "allow" });
    await expect.poll(() => answerA.some((answer) => answer.id === "approval-a")).toBe(true);

    await ok(session.api!, "POST", `/api/bots/${botId}/interrupt`, { threadId: taskA });
    await settled(botId, taskA, 10_000);
    expect((await taskState(botId, taskB)).busy).toBe(true);
    expect((await internal(session, tokenA, "POST", memoryPath, { action: "append", text: "expired write" })).status).toBe(401);
    expect((await internal(session, tokenB, "POST", memoryPath, { action: "append", text: "B is still authorized." })).status).toBe(200);
    release(session, models[1]!, "finish B");
    await settled(botId, taskB, 15_000);
    const messages = async (threadId: string) => (await ok(session.api!, "GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
    const messagesA = await messages(taskA);
    const messagesB = await messages(taskB);
    expect(JSON.stringify(messagesA)).not.toContain("ONLY_B");
    expect(JSON.stringify(messagesB)).not.toContain("ONLY_A");
    expect(messagesB.some((message) => message.role === "bot" && message.text?.includes("ONLY_B"))).toBe(true);

    const userA = messagesA.find((message) => message.role === "user");
    expect((await api("POST", `/api/bots/${botId}/messages/${userA.id}/edit`, { threadId: taskB, text: "wrong task" })).status).toBe(404);
    expect((await api("POST", `/api/bots/${botId}/active-branch`, { threadId: taskB, messageId: userA.id })).status).toBe(404);

    await ok(session.api!, "POST", `/api/bots/${botId}/tasks/${taskA}`, {});
    const legacyModel = models.at(-1)!;
    // Adaptation: a bot-level model change from a client that does not name a thread is refused once there are two.
    expect((await api("PATCH", `/api/bots/${botId}`, { modelSelection: { instanceId: "claude", model: legacyModel } })).status).toBe(409);
    await ok(session.api!, "PATCH", `/api/bots/${botId}/tasks/${taskA}`, { modelSelection: { instanceId: "claude", model: legacyModel } });
    const final = await botState(botId);
    expect(final.tasks.find((task: any) => task.threadId === taskA).modelSelection.model).toBe(legacyModel);
    expect(final.tasks.find((task: any) => task.threadId === taskB).modelSelection.model).toBe(models[1]);
    expect(existsSync(join(session.info.dataDir, "task-workspaces", botId))).toBe(true);
  }, 120_000);
});
