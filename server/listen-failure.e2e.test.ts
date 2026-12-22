// The main port taken by another process: every start says so and exits, so the launcher or the container's restart
// policy sees it. The second start on a folder is the one that stayed up and said nothing (2026-12-17-23): with the
// place already seeded, start-up reaches the listen without waiting for anything.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";

import { verificationServerArgs, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { CRASH_EXIT_CODE } from "./restart.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The last line of start-up before the listen, and how long after it a server that has not exited counts as mute. */
const BEFORE_LISTEN = "brand: ", MUTE_AFTER_MS = 15_000;

let dataDir: string, port: number, holder: Server;
beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "dmz-port-taken-"));
  mkdirSync(join(dataDir, "tmp"));
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
  }));
  port = await freePortBlock([0, 1]);
  holder = createServer((_req, res) => res.end("another program"));
  await new Promise<void>((resolve, reject) => { holder.once("error", reject); holder.listen(port, "127.0.0.1", resolve); });
});
afterAll(async () => {
  await new Promise<void>((resolve) => holder.close(() => resolve()));
  await removeTempDir(dataDir);
});

async function start(): Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }> {
  const env = { ...verificationServerEnvironment(process.env, dataDir, port), DMZ_PUBLIC_URL: "https://dmz.example.test" };
  const child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "", mute: ReturnType<typeof setTimeout> | undefined;
  const read = (chunk: Buffer) => {
    output += chunk;
    if (!mute && output.includes(BEFORE_LISTEN)) mute = setTimeout(() => child.kill("SIGKILL"), MUTE_AFTER_MS);
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  try {
    return await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal, output }));
    });
  } finally {
    clearTimeout(mute);
    await waitForExit(child, { signal: "SIGKILL" });
  }
}

it.each(["first", "second"])("names the taken port and exits on the %s start on the same data folder", async () => {
  const { code, signal, output } = await start();
  expect({ code, signal }, output).toEqual({ code: CRASH_EXIT_CODE, signal: null });
  expect(output).toContain(`EADDRINUSE: address already in use 127.0.0.1:${port}`);
  expect(output).not.toContain("dmzbot server on http");
}, 90_000);
