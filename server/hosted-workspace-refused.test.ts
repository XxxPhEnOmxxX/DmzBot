import { spawn } from "node:child_process";
import { serverModeEnvironment } from "./testing/fixture-fetch.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { freePortBlock } from "./testing/ports.ts";

const ROOT = join(import.meta.dirname, "..");
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function start(extra: NodeJS.ProcessEnv): Promise<{ code: number | null; stderr: string }> {
  const dir = mkdtempSync(join(tmpdir(), "dmz-hosted-refused-"));
  dirs.push(dir);
  const child = spawn(process.execPath, [join(import.meta.dirname, "index.ts")], {
    cwd: ROOT,
    env: {
      ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: dir, USERPROFILE: dir, DMZ_DATA_DIR: join(dir, "data"), DMZ_PORT: String(await freePortBlock([0, 1])),
      ...serverModeEnvironment(process.env), DMZ_MODE: "server",
      ...extra,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr!.on("data", (chunk) => (stderr += chunk));
  const timer = setTimeout(() => child.kill("SIGTERM"), 30_000);
  try {
    return { code: await new Promise<number | null>((resolve) => child.once("close", resolve)), stderr };
  } finally {
    clearTimeout(timer);
  }
}

describe("a server configured as a hosted workspace", () => {
  it.each([
    ["DMZ_ADMIN_URL", { DMZ_ADMIN_URL: "https://admin.example.test", DMZ_ADMIN_WORKSPACE: "acme" }],
    ["DMZ_ADMIN_MEMBERSHIP", { DMZ_ADMIN_MEMBERSHIP: "portal" }],
    ["DMZ_HOSTED_MODELS", { DMZ_HOSTED_MODELS: "{}" }],
    ["DMZ_HOSTED_MODEL_TOKEN", { DMZ_HOSTED_MODEL_TOKEN: "x" }],
  ])("refuses to start with %s set, naming the variables to remove", async (_name, extra) => {
    const { code, stderr } = await start(extra);
    expect(code).toBe(1);
    expect(stderr).toContain("DmzBot startup failed: hosted workspaces are not available in DmzBot.");
    expect(stderr).toContain("DMZ_ADMIN_URL, DMZ_ADMIN_WORKSPACE and DMZ_ADMIN_MEMBERSHIP");
  }, 60_000);
});
