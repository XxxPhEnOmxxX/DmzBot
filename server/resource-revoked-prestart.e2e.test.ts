import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { engineLaunches, engineReady, engineUp as alive } from "./testing/prestarted-engine.ts";

// Withdrawing a server also takes the engine that was started ahead of a message with it in hand (ADR 0025): nobody
// sends anything, and it is replaced or closed long before it would have closed for being idle.
const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));

it("closes an engine started ahead once a server it was given is taken back", async () => {
  const fixture = await launchVerificationServer(process.env);
  const { dataDir, url, logPath } = fixture.info;
  let server: ChildProcess | undefined;
  const launchesFile = join(dataDir, "launches.jsonl"), readyFile = join(dataDir, "ready");
  const api = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body, { signal: AbortSignal.timeout(30_000) });
    expect(answer.status < 300, `${method} ${path}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 300)}`).toBe(true);
    return answer.body as any;
  };
  const control = async (...args: string[]) => {
    const result = await runControlDmz(args, { env: fixture.auth!.env }) as any;
    return result;
  };
  const launches = () => engineLaunches(launchesFile);
  try {
    // Restarted with an idle time short enough to see the engine close, and without the free-memory reading so the
    // runner's free memory does not decide the outcome.
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const log = openSync(logPath, "a", 0o600);
    const env = { ...verificationServerEnvironment(process.env, dataDir, Number(new URL(url).port)), DMZ_SESSION_IDLE_MS: "30000",
      DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_READY: readyFile };
    server = spawn(process.execPath, verificationServerArgs(env), { cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log] });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fixture.api!("GET", "/api/health", undefined, { signal: AbortSignal.timeout(1_000) })).status === 200; } catch { return false; }
    }, { timeout: 30_000 }).toBe(true);

    await api("POST", "/api/mcp/servers", { name: "notes", command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] });
    await api("PATCH", "/api/mcp/servers/notes", { enabled: true });
    const { bot } = await control("new-bot", "--name", "Prestart bot");
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [bot.id] });
    const first = bot.activeTaskId as string;
    const second = (await api("POST", `/api/bots/${bot.id}/tasks`, { select: false })).task.threadId as string;
    for (const threadId of [first, second]) {
      await control("send", "--bot", bot.id, "--task", threadId, "--text", "Reply briefly.");
      expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    }
    await expect.poll(() => launches().every((launch) => !alive(launch.pid)), { timeout: 60_000, interval: 250 }).toBe(true);
    const launched = launches().length;
    await api("POST", `/api/bots/${bot.id}/tasks/${first}?messages=0`);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(launched + 1);
    const spare = launches().at(-1)!;
    await engineReady(readyFile, spare.pid, () => api("GET", "/api/health"));
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(alive(spare.pid), "it stays while nothing about the bot changes").toBe(true);

    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "none" });
    await expect.poll(() => alive(spare.pid), { timeout: 10_000, interval: 250 }).toBe(false);
  } finally {
    await waitForExit(server, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 180_000);
