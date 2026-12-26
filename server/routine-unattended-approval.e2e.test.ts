// What a routine run asks with nobody watching: the real server and Claude permission broker, and a fake engine. An
// approval is answered by the mandate at once, never carded (ADR 0021); a question still waits for the person.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { openSse, type SseRecorder } from "./testing/sse.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

let fixture: VerificationServer | undefined;
let events: SseRecorder | undefined;
let socket: Socket | undefined;
afterEach(async () => {
  socket?.destroy();
  events?.close();
  await fixture?.close();
});

it("denies an approval at once without a card, and still waits for the person on a question", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, []);
  const { url, dataDir } = fixture.info;
  const dump = join(dataDir, "claude-turn.json");
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture!.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const bot = (await runControlDmz(["new-bot", "--name", "Inbox bot"], { env: fixture!.auth!.env }) as any).bot;
  // Each launch writes where the test can find its permission broker.
  const wrapper = join(dataDir, "claude-dumping.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)};`,
    `await import(${JSON.stringify(new URL("./testing/fake-claude-cli.ts", import.meta.url).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/claude", { cli: wrapper });
  await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask" });
  const { routine } = await api("POST", "/api/routines", {
    name: "Inbox brief", prompt: "Search my inbox and summarise it.", botId: bot.id, timeoutMinutes: 5,
    schedule: { type: "cron", expression: "0 7 * * *", timeZone: "Europe/London" },
  });
  events = await openSse(`${url}/api/events`, {}, { as: fixture!.auth! });
  const notified = () => events!.frames.filter((frame) => frame.kind === "notify").map((frame) => frame.notification as { kind: string; title: string; body: string });
  const run = async () => (await api("GET", "/api/routines")).runs.find((candidate: any) => candidate.routineId === routine.id);

  await api("POST", `/api/routines/${routine.id}/run`);
  await expect.poll(() => existsSync(dump), { timeout: hostTimeout(15_000) }).toBe(true);
  const launch = JSON.parse(readFileSync(dump, "utf8"));
  expect(launch.argv).toContain("--permission-prompt-tool");
  socket = connect(launch.askSocket);
  await new Promise<void>((resolve, reject) => { socket!.once("connect", resolve); socket!.once("error", reject); });
  const answers: any[] = [];
  socket.on("data", (chunk) => { for (const line of String(chunk).split("\n").filter(Boolean)) answers.push(JSON.parse(line)); });
  socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool: "Bash", input: { command: "rm -rf ./old" } })}\n`);
  await expect.poll(() => answers.map((answer) => answer.behavior), { timeout: hostTimeout(15_000) }).toEqual(["deny"]);
  expect((await run()).status).toBe("running");
  socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), kind: "question", tool: "ask_user", input: { question: "Which inbox should I read?" } })}\n`);

  await expect.poll(run, { timeout: hostTimeout(15_000) }).toMatchObject({ status: "waiting", attention: "Which inbox should I read?" });
  await expect.poll(notified, { timeout: hostTimeout(15_000) }).toContainEqual(expect.objectContaining({
    body: "Inbox brief: Which inbox should I read?",
  }));
  const waiting = await run();
  const chat = async () => (await api("GET", `/api/threads/${waiting.resultsThreadId ?? bot.threadId}/messages?limit=100`)).messages as any[];
  const copy = (await chat()).find((message: any) => message.automation?.runId === waiting.id && message.kind === "options");
  expect(copy).toMatchObject({ card: { requestType: "question" }, automation: { needsYou: true } });

}, hostTimeout(90_000));
