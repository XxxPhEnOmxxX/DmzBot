import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { handleToolCall, request } from "../scripts/mcp-server.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { fixtureFetch, serverModeEnvironment } from "./testing/fixture-fetch.ts";
import { DmzBotApiError } from "../scripts/mcp-base-url.ts";

/** `request` of scripts/mcp-server.ts, as the fixture's owner through the proxy: the server takes nobody's. */
const ownerRequest = async (session: Awaited<ReturnType<typeof launchVerificationServer>>, path: string, options: RequestInit = {}): Promise<any> => {
  const response = await fixtureFetch(session.info.url + path, { ...options, headers: { "content-type": "application/json" } }, session.auth!);
  const text = await response.text();
  if (!response.ok) throw new DmzBotApiError(response.status, `DmzBot API error (${response.status}): ${text}`);
  return JSON.parse(text);
};

/** `new-bot --section` is the administrator's, which the fixture's script token is not: the owner's session makes it. */
const cliAs = async (session: Awaited<ReturnType<typeof launchVerificationServer>>, args: string[]): Promise<any> => {
  if (args[0] !== "new-bot" || !args.includes("--section")) return runControlDmz(args, { env: session.auth!.env });
  const flag = (name: string) => args[args.indexOf(name) + 1];
  const { bot } = await ownerRequest(session, "/api/bots", { method: "POST", body: JSON.stringify({ name: flag("--name"), section: flag("--section") }) });
  return { bot: { ...bot, activeTaskId: bot.threadId } };
};



it("boots, starts an interrupted routine once more, and reports it back to its source room", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  const { url, dataDir, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  try {
    const { bot } = await runControlDmz(["new-bot", "--name", "Recovery lead"], { env: fixture.auth!.env }) as any;
    const { channel } = await handleToolCall("create_channel", { name: "Recovery room", member_ids: [bot.id] },
      (path, options) => request(path, { ...options, headers: { ...options?.headers, authorization: `Bearer ${fixture.auth!.token}` } }, url)) as any;
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    // Reproduce the persisted state of an interrupted process, not a second live writer.
    writeFileSync(join(dataDir, "routines.json"), JSON.stringify({ version: 1, routines: [], runs: [{
      id: "interrupted-room-run", routineId: "interrupted-routine", routineName: "Room report",
      botId: bot.id, target: "bot", runOn: "computer", sourceThreadId: channel.activeTaskId,
      status: "running", prompt: "Report once", createdAt: Date.now(), scheduledFor: Date.now(),
    }] }));
    const env: NodeJS.ProcessEnv = process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {};
    for (const key of ["SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "LC_ALL", "TZ"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    Object.assign(env, {
      HOME: dataDir, USERPROFILE: dataDir, DMZ_DATA_DIR: dataDir,
      APPDATA: join(dataDir, "AppData", "Roaming"), LOCALAPPDATA: join(dataDir, "AppData", "Local"),
      XDG_CONFIG_HOME: join(dataDir, ".config"), XDG_CACHE_HOME: join(dataDir, ".cache"),
      XDG_DATA_HOME: join(dataDir, ".local", "share"), HERMES_HOME: join(dataDir, ".hermes"),
      TEMP: join(dataDir, "tmp"), TMP: join(dataDir, "tmp"), TMPDIR: join(dataDir, "tmp"),
      DMZ_PORT: new URL(url).port, DMZ_WEBHOOK_PORT: String(Number(new URL(url).port) + 1),
      PATH: dirname(process.execPath), FAKE_CLAUDE_MODE: "happy",
      ...serverModeEnvironment(process.env),
    });
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      if (restarted?.exitCode !== null) throw new Error(readFileSync(logPath, "utf8"));
      return fetch(url + "/api/health").then(r => r.ok).catch(() => false);
    }, { timeout: 10_000, interval: 150 }).toBe(true);
    const runs = async () => (await ownerRequest(fixture, "/api/routines") as any).runs as any[];
    expect((await runs())[0]).toMatchObject({ status: "queued", retried: "restarted" });
    await expect.poll(async () => (await runs())[0]?.status, { timeout: 30_000 }).toBe("completed");
    expect(await runs()).toMatchObject([{ id: "interrupted-room-run", retried: "restarted" }]);
    const { messages } = await ownerRequest(fixture, `/api/threads/${channel.activeTaskId}/messages`) as any;
    expect(messages.filter((m: any) => m.routineRun?.runId === "interrupted-room-run"))
      .toMatchObject([{ routineRun: { status: "completed" } }]);
    const { groups } = await ownerRequest(fixture, "/api/bots") as any;
    expect(groups.find((g: any) => g.id === channel.id).working).toBe(false);
    // Store catches subscriber exceptions, so a healthy server alone does not prove recovery broadcasts were safe.
    expect(readFileSync(logPath, "utf8")).not.toMatch(/ReferenceError|store: change listener threw/);
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 60_000);

it("keeps a routine waiting through a restart, reruns its cut teammate once, and completes it", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  const { url, dataDir, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  try {
    const cli = (...args: string[]) => cliAs(fixture, args);
    const { bot: chief } = await cli("new-bot", "--name", "Clive", "--section", "Leadership");
    const { bot: mate } = await cli("new-bot", "--name", "Mira", "--section", "Engineering");
    await ownerRequest(fixture, `/api/bots/${chief.id}`, { method: "PATCH", body: JSON.stringify({ chiefOfStaff: true, managedSections: ["Engineering"], acknowledgePeerScope: true }) });
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const at = Date.now() - 60_000;
    writeFileSync(join(dataDir, "routines.json"), JSON.stringify({ version: 1, routines: [], runs: [{
      id: "cut-run", routineId: "cut-routine", routineName: "Weekly export", botId: chief.id, target: "bot", runOn: "computer",
      threadId: chief.activeTaskId, status: "running", prompt: "Have Engineering build the export", createdAt: at, scheduledFor: at, startedAt: at,
    }] }));
    const node = { result: "", executions: 0, kind: "work", restarts: 0, rootId: "cut-root" };
    writeFileSync(join(dataDir, "room-handoffs.json"), JSON.stringify([
      { ...node, id: "cut-root", key: "root", botId: chief.id, threadId: chief.activeTaskId, text: "Have Engineering build the export", createdAt: at, status: "source", reported: true, executions: 1 },
      { ...node, id: "cut-work", parentId: "cut-root", key: "build", botId: mate.id, threadId: mate.activeTaskId, text: "Build the export", createdAt: at + 1, startedAt: at + 2, status: "running", reported: false },
    ]));
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { ...verificationServerEnvironment(process.env, dataDir, Number(new URL(url).port), { serverMode: true }), FAKE_CLAUDE_MODE: "happy" },
      stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      if (restarted?.exitCode !== null) throw new Error(readFileSync(logPath, "utf8"));
      return fetch(url + "/api/health").then(r => r.ok).catch(() => false);
    }, { timeout: 10_000, interval: 150 }).toBe(true);
    const run = async () => ((await ownerRequest(fixture, "/api/routines") as any).runs as any[]).find((r) => r.id === "cut-run");
    const nodes = () => readHandoffs(dataDir);
    expect(existsSync(join(dataDir, "room-handoffs.json.migrated"))).toBe(true);
    expect(await run()).toMatchObject({ status: "waiting" });
    expect((await run()).error).toBeUndefined();
    await expect.poll(() => nodes().find((n: any) => n.id === "cut-work")?.status, { timeout: 20_000 }).toBe("completed");
    expect(nodes().find((n: any) => n.id === "cut-work")).toMatchObject({ restarts: 1, executions: 1, result: expect.stringContaining("hello from fake claude") });
    const mates = (await ownerRequest(fixture, `/api/threads/${mate.activeTaskId}/messages`) as any).messages as any[];
    expect(mates.filter((m) => m.tool?.name === "Resuming after a restart")).toHaveLength(1);
    await expect.poll(async () => (await run())?.status, { timeout: 30_000 }).toBe("completed");
    expect((await run()).output).toContain("hello from fake claude");
    await expect.poll(() => nodes().find((n: any) => n.id === "cut-root")?.status, { timeout: 15_000 }).toBe("completed");
    const chiefs = (await ownerRequest(fixture, `/api/threads/${chief.activeTaskId}/messages`) as any).messages as any[];
    expect(chiefs.some((m) => m.tool?.name === "Mira was cut off by a restart; resuming")).toBe(true);
    expect(chiefs.some((m) => m.tool?.name === "Mira replied")).toBe(true);
    expect(chiefs.some((m) => String(m.tool?.name ?? "").startsWith("Resumed with Mira results after a restart"))).toBe(true);
    expect(nodes().map((n: any) => [n.id, n.status, n.executions])).toEqual([["cut-root", "completed", 2], ["cut-work", "completed", 1]]);
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 45_000);
