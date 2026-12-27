// What the engine asks in a turn nobody watches (ADR 0021), on a real server with the fake engine's permission broker.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

let fixture: VerificationServer | undefined;
let socket: Socket | undefined;
afterEach(async () => {
  socket?.destroy();
  await fixture?.close();
});

it("runs a routine at Ask without the mandate, refuses its command without a card, and keeps the bot's level once freed", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, []);
  const { url, dataDir } = fixture.info;
  const dump = join(dataDir, "claude-turn.json");
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture!.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: fixture.auth!.env }) as any).bot;
  const wrapper = join(dataDir, "claude-dumping.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)};`,
    `await import(${JSON.stringify(new URL("./testing/fake-claude-cli.ts", import.meta.url).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/claude", { cli: wrapper });
  await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
  const { routine } = await api("POST", "/api/routines", { name: "Nightly", prompt: "Tidy the folder.", botId: bot.id, timeoutMinutes: 5, schedule: { type: "once", at: Date.now() + 86_400_000 } });
  const run = async () => (await api("GET", "/api/routines")).runs.findLast((one: any) => one.routineId === routine.id);
  const launched = async () => {
    rmSync(dump, { force: true });
    await api("POST", `/api/routines/${routine.id}/run`);
    await expect.poll(() => existsSync(dump), { timeout: hostTimeout(30_000) }).toBe(true);
    return JSON.parse(readFileSync(dump, "utf8"));
  };

  const first = await launched();
  expect(first.argv).toContain("--permission-prompt-tool");
  socket = connect(first.askSocket);
  await new Promise<void>((resolve, reject) => { socket!.once("connect", resolve); socket!.once("error", reject); });
  const answers: any[] = [];
  socket.on("data", (chunk) => { for (const line of String(chunk).split("\n").filter(Boolean)) answers.push(JSON.parse(line)); });
  for (const tool of ["Bash", "a_tool_nobody_knows"]) socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool, input: { command: "rm -rf ./old" } })}\n`);
  await expect.poll(() => answers.map((answer) => answer.behavior), { timeout: hostTimeout(30_000) }).toEqual(["deny", "deny"]);
  const threadId = (await run()).threadId;
  const messages = (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
  expect(messages.filter((message) => message.card?.requestId)).toEqual([]);
  expect((await run()).status).toBe("running");
  const events = (await api("GET", `/api/automations/${routine.id}/activity`)).events as Array<{ type: string; cls?: string }>;
  expect(events.filter((one) => one.type === "mandate-refused").map((one) => one.cls)).toContain("native");
  await api("POST", `/api/routine-runs/${(await run()).id}/cancel`);

  await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: [], native: "free", outside: "refuse" });
  const second = await launched();
  expect(first.argv).not.toContain("bypassPermissions");
  expect(second.argv).toContain("bypassPermissions"); // free: the bot's own level
}, hostTimeout(180_000));

it("holds a command for the responsible's answer, and tells the engine what they said", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, []);
  const { url, dataDir } = fixture.info;
  const dump = join(dataDir, "claude-turn.json");
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture!.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: fixture.auth!.env }) as any).bot;
  const wrapper = join(dataDir, "claude-dumping.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)};`,
    `await import(${JSON.stringify(new URL("./testing/fake-claude-cli.ts", import.meta.url).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/claude", { cli: wrapper });
  const { routine } = await api("POST", "/api/routines", { name: "Nightly", prompt: "Tidy the folder.", botId: bot.id, timeoutMinutes: 5, schedule: { type: "once", at: Date.now() + 86_400_000 } });
  await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: [], native: "refused", outside: "wait" });
  const run = async () => (await api("GET", "/api/routines")).runs.find((one: any) => one.routineId === routine.id);
  await api("POST", `/api/routines/${routine.id}/run`);
  await expect.poll(() => existsSync(dump), { timeout: hostTimeout(30_000) }).toBe(true);
  socket = connect(JSON.parse(readFileSync(dump, "utf8")).askSocket);
  await new Promise<void>((resolve, reject) => { socket!.once("connect", resolve); socket!.once("error", reject); });
  const answers: any[] = [];
  socket.on("data", (chunk) => { for (const line of String(chunk).split("\n").filter(Boolean)) answers.push(JSON.parse(line)); });
  const pendings = async () => (await api("GET", `/api/automations/${routine.id}/activity`)).pendings as Array<{ id: string; target?: string }>;
  for (const [command, allow] of [["rm -rf ./old", true], ["rm -rf ./new", false]] as const) {
    socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool: "Bash", input: { command } })}\n`);
    await expect.poll(async () => (await pendings()).length, { timeout: hostTimeout(30_000) }).toBe(1);
    const [pending] = await pendings();
    expect(pending!.target).toContain(command);
    expect((await run()).status).toBe("waiting");
    const before = answers.length;
    await api("POST", `/api/automations/${routine.id}/pendings/${pending!.id}`, { allow });
    await expect.poll(() => answers.length, { timeout: hostTimeout(30_000) }).toBe(before + 1);
    expect(answers.at(-1).behavior).toBe(allow ? "allow" : "deny");
  }
}, hostTimeout(180_000));

it("keeps a late yes for the next turn of the run, once, when the engine stopped waiting for it", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, []);
  const { url, dataDir } = fixture.info;
  const dump = join(dataDir, "claude-turn.json"), release = join(dataDir, "end-turn");
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture!.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: fixture.auth!.env }) as any).bot;
  const wrapper = join(dataDir, "claude-dumping.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)};`,
    `process.env.FAKE_CLAUDE_RELEASE = ${JSON.stringify(release)};`,
    `await import(${JSON.stringify(new URL("./testing/fake-claude-cli.ts", import.meta.url).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/claude", { cli: wrapper });
  const { routine } = await api("POST", "/api/routines", { name: "Nightly", prompt: "Tidy the folder.", botId: bot.id, timeoutMinutes: 5, schedule: { type: "once", at: Date.now() + 86_400_000 } });
  await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: [], native: "refused", outside: "wait" });
  const run = async () => (await api("GET", "/api/routines")).runs.find((one: any) => one.routineId === routine.id);
  const turn = () => existsSync(dump) ? JSON.parse(readFileSync(dump, "utf8")) : {};
  const answers: any[] = [];
  const open = async () => {
    socket?.destroy();
    socket = connect(turn().askSocket);
    await new Promise<void>((resolve, reject) => { socket!.once("connect", resolve); socket!.once("error", reject); });
    socket.on("data", (chunk) => { for (const line of String(chunk).split("\n").filter(Boolean)) answers.push(JSON.parse(line)); });
  };
  const ask = (id: string, command: string) => socket!.write(`${JSON.stringify({ t: "ask", id, tool: "Bash", input: { command } })}\n`);
  const pendings = async () => (await api("GET", `/api/automations/${routine.id}/activity`)).pendings as Array<{ id: string }>;
  await api("POST", `/api/routines/${routine.id}/run`);
  await expect.poll(() => existsSync(dump), { timeout: hostTimeout(30_000) }).toBe(true);
  await open();
  const first = randomUUID();
  ask(first, "rm -rf ./old");
  await expect.poll(async () => (await pendings()).length, { timeout: hostTimeout(30_000) }).toBe(1);
  const [pending] = await pendings();
  socket!.write(`${JSON.stringify({ t: "cancel", id: first })}\n`);
  // The engine's lines are read in order: once this free look is answered, the server has taken the withdrawal.
  const look = randomUUID();
  socket!.write(`${JSON.stringify({ t: "ask", id: look, tool: "mcp__computer__screenshot", input: {} })}\n`);
  await expect.poll(() => answers.find((one) => one.id === look)?.behavior, { timeout: hostTimeout(30_000) }).toBe("allow");
  await api("POST", `/api/automations/${routine.id}/pendings/${pending!.id}`, { allow: true });
  // The turn the engine went on with is left alone.
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect((await run()).status).toBe("running");
  rmSync(dump);
  writeFileSync(release, "");
  await expect.poll(() => JSON.stringify(turn().prompt ?? ""), { timeout: hostTimeout(30_000) }).toContain("allowed Bash");
  rmSync(release);
  await open();
  answers.length = 0;
  ask(randomUUID(), "rm -rf ./old");
  await expect.poll(() => answers.map((one) => one.behavior), { timeout: hostTimeout(30_000) }).toEqual(["allow"]);
  // That one call and no other: the same again waits for a new yes.
  ask(randomUUID(), "rm -rf ./old");
  await expect.poll(async () => (await pendings()).length, { timeout: hostTimeout(30_000) }).toBe(1);
  expect((await pendings())[0]!.id).not.toBe(pending!.id);
}, hostTimeout(180_000));

it("tells Pi, which runs its own tools at any level, to ask in a routine the mandate has not freed", async () => {
  fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, undefined, []);
  const { url, dataDir } = fixture.info;
  const dump = join(dataDir, "pi-turns.jsonl");
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture!.auth!);
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const bot = (await runControlDmz(["new-bot", "--name", "Clive"], { env: fixture.auth!.env }) as any).bot;
  const wrapper = join(dataDir, "pi-dumping.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_PI_DUMP = ${JSON.stringify(dump)};`,
    `await import(${JSON.stringify(new URL("./testing/fake-pi-cli.ts", import.meta.url).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/pi", { cli: wrapper });
  await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "pi", model: "openai/gpt-4o" } });
  const { routine } = await api("POST", "/api/routines", { name: "Nightly", prompt: "Tidy the folder.", botId: bot.id, timeoutMinutes: 5, schedule: { type: "once", at: Date.now() + 86_400_000 } });
  const launched = async () => {
    rmSync(dump, { force: true });
    await api("POST", `/api/routines/${routine.id}/run`);
    const turns = () => !existsSync(dump) ? [] : readFileSync(dump, "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((row) => row.argv?.includes("-e"));
    await expect.poll(() => turns().length, { timeout: hostTimeout(30_000) }).toBeGreaterThan(0);
    await expect.poll(async () => (await api("GET", "/api/routines")).runs.findLast((one: any) => one.routineId === routine.id).status, { timeout: hostTimeout(30_000) }).not.toBe("running");
    return turns().at(-1).mcpConfig;
  };

  expect(await launched()).toMatchObject({ nativeAsks: true });
  await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: [], native: "free", outside: "refuse" });
  expect((await launched()).nativeAsks).toBeUndefined();
}, hostTimeout(180_000));
