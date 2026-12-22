// A quiet turn's reason comes from the engine's own log, which on a Team Cloud is in the conversation's engine home and
// not in the server's HOME. Scripted ACP peer; the test writes the rows where the engine would.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ensureDirs } from "../../config.ts";
import type { ProviderInstance } from "../../contracts.ts";
import { engineHomes } from "../../engine-homes/engine-homes.ts";
import { audienceHome } from "../../engine-homes/layout.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { createOpenCodeDriver } from "./opencode-go.ts";
import * as quietStatus from "./quiet-status.ts";
import { QwenAgentDriver } from "./qwen.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "../../testing/fake-acp-cli.ts");
const SESSION = "quiet-session";
const LIMIT = /rate limit \(HTTP 429\)|Usage limit reached/;
const ENGINES = [
  {
    name: "Qwen", driver: QwenAgentDriver, log: `.qwen/debug/${SESSION}.txt`, environment: {}, stamp: () => `${new Date().toISOString()} `,
    row: "[WARN] [RETRY] Attempt 1 failed with status 429. Retrying after explicit delay of 20000ms... {",
  },
  {
    name: "OpenCode", driver: createOpenCodeDriver(async () => ({ default: "", options: [] })), log: ".local/share/opencode/log/opencode.log",
    model: "opencode/big-pickle", environment: { FAKE_ACP_MODELS: "opencode/big-pickle" }, stamp: () => "",
    row: `timestamp=2026-10-28T22:11:15.919Z level=ERROR run=fixture_run message="stream error" providerID=opencode-go modelID=kimi-k3 session.id=${SESSION} small=false agent=build mode=primary error.error="AI_APICallError: Usage limit reached"`,
  },
] as const;

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function quietTurn(engine: (typeof ENGINES)[number], input: { homes: boolean; logIn: "server" | "engine home"; quietMs: number; early?: boolean }) {
  ensureDirs();
  vi.spyOn(quietStatus, "sampleProcessTree").mockResolvedValue({ cpuMs: 0, connections: 1 });
  vi.stubEnv("DMZ_ACP_QUIET_NOTICE_MS", input.early ? "1200" : "300");
  vi.stubEnv("DMZ_ACP_QUIET_TICK_MS", "50");
  vi.stubEnv("DMZ_ACP_LIMIT_QUIET_MS", "400");
  const home = mkdtempSync(join(tmpdir(), "dmz-quiet-home-")), dataDir = join(home, "data"), cwd = join(home, "work"), calls = join(home, "calls.jsonl");
  cleanups.push(() => removeTempDir(home));
  mkdirSync(cwd);
  const instance = await engine.driver.create({
    instanceId: `quiet-home-${engine.name}`, displayName: engine.name, enabled: true, config: { cli: FAKE_CLI, fullAuto: false },
    environment: {
      HOME: home, USERPROFILE: home, FAKE_ACP_MODE: "quiet-then-answer", FAKE_ACP_QUIET_MS: String(input.quietMs), FAKE_ACP_SESSION_ID: SESSION, FAKE_ACP_RPC_APPEND_FILE: calls, ...engine.environment,
    },
  } as never) as ProviderInstance;
  cleanups.push(() => instance.dispose?.());
  if (input.homes) {
    engineHomes.start({ dataDir, serverHome: home, audienceOf: () => "team", threads: () => [], log: () => {}, commonSignIns: true });
    cleanups.push(() => engineHomes.stop());
  }
  const log = join(input.logIn === "server" ? home : audienceHome(dataDir, "team"), engine.log);
  mkdirSync(dirname(log), { recursive: true });
  // One row, as a row that repeats restarts the limit's wait: past the quiet notice's delay, or well before it.
  let row: ReturnType<typeof setTimeout> | undefined;
  const writing = setInterval(() => {
    if (!existsSync(calls) || !readFileSync(calls, "utf8").includes('"session/prompt"')) return;
    clearInterval(writing);
    row = setTimeout(() => appendFileSync(log, `${engine.stamp()}${engine.row}\n`), input.early ? 100 : 700);
  }, 50);
  cleanups.push(() => { clearInterval(writing); clearTimeout(row); });
  const recorder = recordEvents(instance.adapter);
  const { turnId } = await engineHomes.within("t-quiet", () => instance.adapter.sendTurn({
    threadId: "t-quiet", text: "go", cwd, ...("model" in engine ? { model: engine.model } : {}),
  }));
  const done = await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId);
  const notices = recorder.events.flatMap((event) => event.type === "runtime.notice" ? [event.message] : []).join("\n");
  return { done, notices };
}

describe.skipIf(process.platform === "win32").each(ENGINES)("a quiet $name turn", (engine) => {
  it("is told why and ended as a usage limit from the log in the conversation's engine home", async () => {
    const { done, notices } = await quietTurn(engine, { homes: true, logIn: "engine home", quietMs: 6_000 });
    expect(notices).toMatch(LIMIT);
    expect(done).toMatchObject({ ok: false, stopReason: "quota" });
  }, 30_000);

  it("never takes its reason from the server's own log while the conversation has an engine home", async () => {
    const { done, notices } = await quietTurn(engine, { homes: true, logIn: "server", quietMs: 2_500 });
    expect(notices).toMatch(/waiting on its model/);
    expect(notices).not.toMatch(LIMIT);
    expect(done).toMatchObject({ ok: true });
  }, 30_000);

  it("reads the log in the server's HOME where there are no engine homes", async () => {
    const { done, notices } = await quietTurn(engine, { homes: false, logIn: "server", quietMs: 6_000 });
    expect(notices).toMatch(LIMIT);
    expect(done).toMatchObject({ ok: false, stopReason: "quota" });
  }, 30_000);

  it.each([["an engine home", true], ["no engine home", false]] as const)("is ended as a usage limit logged once, before the quiet notice was due, with %s", async (_, homes) => {
    const { done } = await quietTurn(engine, { homes, logIn: homes ? "engine home" : "server", quietMs: 6_000, early: true });
    expect(done).toMatchObject({ ok: false, stopReason: "quota" });
  }, 30_000);
});
