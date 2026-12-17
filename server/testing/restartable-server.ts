// A real fake-engine server in a temporary home that can be stopped and started again on the same data and port, so a
// test can prove what survives a restart. Same environment as control-dmz's launch: no user data, no developer CLIs.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "./cleanup.ts";
import { freePortBlock } from "./ports.ts";
import { seedOwner, type FixtureOwner } from "./server-fixture.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export interface RestartableServer {
  url: string;
  port: number;
  dataDir: string;
  logPath: string;
  /** The scripted engine's plan file (`room-plan.json`), present when launched with `scripted`. */
  planPath: string;
  /** The webhook receiver's base URL. */
  hooksUrl: string;
  /** Server mode only: the owner, seeded at the first start; identity.db keeps them across restarts. */
  auth?: FixtureOwner["auth"];
  /** Server mode only: a request through the reverse proxy, as the owner unless `as` names someone else. */
  api?: FixtureOwner["api"];
  stop(): Promise<void>;
  start(): Promise<void>;
  /** Stop and delete the temporary home. */
  close(): Promise<void>;
}

export async function launchRestartableServer(options: { scripted?: boolean; dataDirRoot?: string; serverMode?: boolean } = {}): Promise<RestartableServer> {
  const port = await freePortBlock([0, 1]);
  // Native browser daemons use UNIX sockets, and a macOS temp home can exceed their path limit.
  const dataDir = mkdtempSync(join(options.dataDirRoot ?? tmpdir(), "dmz-restartable-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  const planPath = join(dataDir, "room-plan.json");
  if (options.scripted) writeFileSync(planPath, "{}");
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ language: "en", instances: { claude: {
    driver: "claudeAgent", displayName: "Verification fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") },
    ...(options.scripted ? { environment: { FAKE_CLAUDE_ROOM_PLAN: planPath } } : {}),
  } } }, null, 2));
  // Kept after close, for a failed run's evidence.
  const evidenceDir = join(tmpdir(), "dmzbot-verification-evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const logPath = join(evidenceDir, `restartable-${Date.now()}-${process.pid}.log`);
  const url = `http://127.0.0.1:${port}`;
  let child: ChildProcess | undefined;

  const start = async () => {
    const env = verificationServerEnvironment(process.env, dataDir, port, { serverMode: options.serverMode !== false });
    const log = openSync(logPath, "a", 0o600);
    child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", log, log] });
    closeSync(log);
    const deadline = Date.now() + 30_000;
    for (;;) {
      if (child.exitCode !== null) throw new Error(`the server exited before it was ready; see ${logPath}`);
      try {
        const body = await (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).json() as { app?: string };
        if (body.app === "dmzbot") return;
      } catch { /* not listening yet */ }
      if (Date.now() > deadline) throw new Error(`the server did not become ready; see ${logPath}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  const stop = async () => {
    await waitForExit(child, { signal: "SIGTERM", graceMs: 15_000 });
    child = undefined;
  };
  await start();
  let owner: FixtureOwner | undefined;
  try {
    if (options.serverMode !== false) owner = seedOwner(dataDir, url);
  } catch (error) {
    await stop();
    await removeTempDir(dataDir);
    throw error;
  }
  return {
    url, port, dataDir, logPath, planPath, hooksUrl: `http://127.0.0.1:${port + 1}`,
    ...owner,
    start, stop,
    close: async () => { await stop(); await removeTempDir(dataDir); },
  };
}
