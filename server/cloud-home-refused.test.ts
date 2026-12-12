import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { CLOUD_HOME_KEYS } from "./cloud-home.ts";
import { freePortBlock } from "./testing/ports.ts";

const ROOT = join(import.meta.dirname, "..");
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function start(entry: string, extra: NodeJS.ProcessEnv): Promise<{ code: number | null; stderr: string }> {
  const dir = mkdtempSync(join(tmpdir(), "dmz-cloud-refused-"));
  dirs.push(dir);
  const child = spawn(process.execPath, [join(import.meta.dirname, entry)], {
    cwd: ROOT,
    env: {
      ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: dir, USERPROFILE: dir, DMZ_DATA_DIR: join(dir, "data"), DMZ_PORT: String(await freePortBlock([0, 1])),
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

describe.each(["index.ts", "cloud-home-start.ts"])("%s configured for Cloud mode", (entry) => {
  it.each([
    ["DMZ_CLOUD_ROLE", { DMZ_CLOUD_ROLE: "home" }],
    ["DMZ_CLOUD_ADMIN_URL", { DMZ_CLOUD_ADMIN_URL: "https://admin.example.test" }],
  ])("refuses to start with %s set, naming the variables to remove", async (_name, extra) => {
    const { code, stderr } = await start(entry, extra);
    expect(code).toBe(1);
    expect(stderr).toContain("Cloud mode is not available in DmzBot.");
    for (const key of CLOUD_HOME_KEYS) expect(stderr).toContain(key);
  }, 60_000);
});
