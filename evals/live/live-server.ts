import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "../../server/testing/cleanup.ts";
import { freePortBlock } from "../../server/testing/ports.ts";
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { seedOwner, type FixtureOwner } from "../../server/testing/server-fixture.ts";
import type { LiveInstance } from "./types.ts";

/** Boots the REAL harness server for the live tier: no fake engine. The one
 * engine instance comes from the developer's opt-in configuration and lands in
 * config.json as a user-configured instance would. Everything else stays
 * hermetic: owned temp data dir, loopback ports, allowlisted environment. */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export interface LiveServerSession {
  url: string;
  /** The seeded owner: the session the requests go as, and what the headless verbs read. */
  auth: FixtureOwner["auth"];
  /** `fetch` of a path of this server, as the owner. */
  fetch(path: string, init?: RequestInit): Promise<Response>;
  dataDir: string;
  logPath: string;
  child: ChildProcess;
  close(): Promise<void>;
}

export function resolveLiveEnvironment(instance: LiveInstance, parentEnv: NodeJS.ProcessEnv): Record<string, string> {
  const environment: Record<string, string> = { ...instance.environment };
  for (const name of instance.environmentFrom ?? []) {
    const value = parentEnv[name];
    if (value !== undefined) environment[name] = value;
  }
  return environment;
}

export async function spawnLiveServer(
  parentEnv: NodeJS.ProcessEnv,
  instance: LiveInstance,
  passEnvNames: string[],
  /** `root`: the checkout whose server runs, for comparing versions. `configure`: changes config.json before the start. */
  { root = ROOT, configure }: { root?: string; configure?: (config: Record<string, unknown>, dataDir: string) => void } = {},
): Promise<LiveServerSession> {
  const port = await freePortBlock([0, 1]);
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-live-eval-"));
  const fixtureTemp = join(dataDir, "tmp");
  mkdirSync(fixtureTemp, { recursive: true });
  const environment = resolveLiveEnvironment(instance, parentEnv);
  const config: Record<string, unknown> = {
    instances: {
      [instance.instanceId]: {
        driver: instance.driver,
        displayName: instance.displayName ?? "Live eval engine",
        ...(instance.config === undefined ? {} : { config: instance.config }),
        ...(Object.keys(environment).length === 0 ? {} : { environment }),
      },
    },
  };
  configure?.(config, dataDir);
  writeFileSync(join(dataDir, "config.json"), JSON.stringify(config, null, 2));
  const logPath = join(dataDir, "live-server.log");
  const childEnv = verificationServerEnvironment(parentEnv, dataDir, port);
  // Only explicitly named variables (plus PATH, so configured CLIs resolve)
  // cross from the developer's shell into the live fixture.
  for (const name of ["PATH", ...passEnvNames]) {
    const value = parentEnv[name];
    if (value !== undefined) childEnv[name] = value;
  }
  const log = openSync(logPath, "a", 0o600);
  const child = spawn(process.execPath, ["--experimental-strip-types", join(root, "server", "index.ts")], {
    cwd: root,
    env: childEnv,
    stdio: ["ignore", log, log],
  });
  closeSync(log);

  const url = "http://127.0.0.1:" + port;
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null || child.signalCode !== null) {
      await removeTempDir(dataDir);
      throw new Error("live server exited before ready; log: " + logPath);
    }
    try {
      const response = await fetch(url + "/api/health", { signal: AbortSignal.timeout(1_000) });
      const body = response.ok ? await response.json() as { app?: string } : null;
      if (body?.app === "dmzbot") break;
    } catch {
    }
    if (Date.now() >= deadline) {
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(dataDir);
      throw new Error("live server did not become ready; log: " + logPath);
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  const { auth } = seedOwner(dataDir, url);
  let closed = false;
  return {
    url,
    auth,
    fetch: (path, init = {}) => fixtureFetch(url + path, init, auth),
    dataDir,
    logPath,
    child,
    async close() {
      if (closed) return;
      closed = true;
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(dataDir);
    },
  };
}
