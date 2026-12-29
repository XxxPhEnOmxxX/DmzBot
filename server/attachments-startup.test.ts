import type { SpawnOptions } from "node:child_process";
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

// Obstruct only the attachments directory in the launcher's disposable home.
// The real child still boots normally and handles real HTTP requests.
vi.mock("node:child_process", async (importOriginal) => {
  const childProcess = await importOriginal<typeof import("node:child_process")>();
  return {
    ...childProcess,
    spawn(command: string, args: readonly string[], options: SpawnOptions) {
      const dataDir = options.env?.DMZ_DATA_DIR;
      if (!dataDir || !args.includes(join(process.cwd(), "server", "index.ts"))) {
        throw new Error("Expected the isolated verification server");
      }
      writeFileSync(join(dataDir, "attachments"), "fixture obstruction");
      return childProcess.spawn(command, args, options);
    },
  };
});

it("starts despite attachment cleanup failure and initializes quota after the directory is repaired", async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, []);
  try {
    await expect(runControlDmz(["doctor"], { env: session.auth!.env })).resolves.toMatchObject({ ok: true });
    expect(readFileSync(session.info.logPath, "utf8")).toContain("attachments: startup partial cleanup failed:");
    const upload = () => fixtureFetch(`${session.info.url}/api/files?name=fixture.txt`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello",
    }, session.auth!);
    const blocked = await upload();
    expect(blocked.status).toBe(500);
    await blocked.text();

    unlinkSync(join(session.info.dataDir, "attachments"));
    const recovered = await upload();
    expect(recovered.status).toBe(201);
    const saved = await recovered.json() as { path: string; bytes: number };
    expect(saved.path.startsWith(join(session.info.dataDir, "attachments"))).toBe(true);
    expect(saved.bytes).toBe(5);
    expect(readFileSync(saved.path, "utf8")).toBe("hello");
  } finally {
    await session.close();
  }
  // Seen once on the runner and not reproduced: should it recur, the message says what was left behind.
  const left = existsSync(session.info.dataDir) ? readdirSync(session.info.dataDir, { recursive: true }) : null;
  expect(left, `left after close: ${JSON.stringify(left)}`).toBeNull();
}, 30_000);
