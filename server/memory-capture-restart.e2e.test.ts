// In server mode, as the seeded owner: the capture lands in the person's own layer of the bot's memory.
// POSIX only: a Windows SIGTERM ends the process without its shutdown hooks.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import type { WireBot } from "../shared/wire.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { waitForExit } from "./testing/cleanup.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

it.skipIf(process.platform === "win32")("captures a turn that was still waiting when the server stopped, after the next start", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-capture-restart-"));
  const routes = join(scratch, "routes.json");
  writeFileSync(routes, JSON.stringify({
    [CAPTURE_MARKER]: JSON.stringify([{ text: "The person plays the cello on Sundays", kind: "fact", evidence: "I play the cello every Sunday morning", confidence: 0.9 }]),
  }));
  const parentEnv = { ...process.env, FAKE_CLAUDE_TEXT_ROUTES: routes };
  const fixture = await launchVerificationServer(parentEnv, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const { url, dataDir } = fixture.info;
  let restarted: ChildProcess | undefined;
  const api = async <T = any>(path: string, method = "GET", body?: unknown, status = 200): Promise<T> => {
    const answer = await fixture.api!(method, path, body);
    expect(answer.status, `${method} ${path}`).toBe(status);
    return answer.body as T;
  };
  const pending = join(dataDir, "memory-capture-pending.json");
  try {
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Cellist" }, 201);
    // a quiet spell far longer than this test: the turn is still waiting at the stop
    await api("/api/config", "PUT", { memory: { captureQuietMs: 600_000 } });
    await runControlDmz(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "I play the cello every Sunday morning."], { env: fixture.auth!.env });
    expect(await runControlDmz(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"], { env: fixture.auth!.env })).toMatchObject({ status: "settled" });

    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const saved = readFileSync(pending, "utf8");
    expect(saved).toContain(bot.threadId);
    expect(saved).not.toContain("cello");

    const config = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8"));
    writeFileSync(join(dataDir, "config.json"), JSON.stringify({ ...config, memory: { ...config.memory, captureQuietMs: 1_000 } }, null, 2));
    const childEnv = verificationServerEnvironment(parentEnv, dataDir, Number(new URL(url).port), { serverMode: true });
    restarted = spawn(process.execPath, verificationServerArgs(childEnv), { cwd: ROOT, env: childEnv, stdio: "ignore" });
    await expect.poll(async () => {
      try {
        return (await fixture.api!("GET", "/api/health")).status === 200;
      } catch {
        return false;
      }
    }, { timeout: 20_000, interval: 150 }).toBe(true);
    // upkeep starts once the engines are read, a moment after health answers
    await expect.poll(async () => (await api<{ text: string }>(`/api/bots/${bot.id}/memory/mine/file?path=MEMORY.md`)).text, { timeout: 20_000 })
      .toContain("The person plays the cello on Sundays");
    expect(existsSync(pending)).toBe(false);
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 90_000);
