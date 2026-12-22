// An exception nothing catches while the server starts is logged and ends the process, on every start. The second start
// on a folder is the one that lost it (2026-12-21-27): with the place already seeded, nothing after the engines load
// leaves the turn Node 24 opened to finish an fs call, where it swallows what a tick throws.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";

import { verificationServerArgs, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { CRASH_EXIT_CODE } from "./restart.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOOKS = pathToFileURL(join(ROOT, "server", "testing", "startup-exception-hooks.mjs")).href;
/** The server listens although start-up threw; one that has not exited this long after counts as having lost it. */
const LISTENING = "dmzbot server on http", LOST_AFTER_MS = 10_000;

let dataDir: string, port: number;
beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "dmz-startup-exception-"));
  mkdirSync(join(dataDir, "tmp"));
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
  }));
  port = await freePortBlock([0, 1]);
});
afterAll(() => removeTempDir(dataDir));

async function start(): Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }> {
  const env = { ...verificationServerEnvironment(process.env, dataDir, port), DMZ_PUBLIC_URL: "https://dmz.example.test" };
  const child = spawn(process.execPath, ["--import", HOOKS, ...verificationServerArgs(env)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "", lost: ReturnType<typeof setTimeout> | undefined;
  const read = (chunk: Buffer) => {
    output += chunk;
    if (!lost && output.includes(LISTENING)) lost = setTimeout(() => child.kill("SIGKILL"), LOST_AFTER_MS);
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  try {
    return await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal, output }));
    });
  } finally {
    clearTimeout(lost);
    await waitForExit(child, { signal: "SIGKILL" });
  }
}

it.each(["first", "second", "third"])("logs an exception nothing catches and exits on the %s start on the same data folder", async () => {
  const { code, signal, output } = await start();
  expect({ code, signal }, output).toEqual({ code: CRASH_EXIT_CODE, signal: null });
  expect(output).toContain("crash guard: uncaught exception outside any turn: Error: test fault: start-up");
}, 90_000);
