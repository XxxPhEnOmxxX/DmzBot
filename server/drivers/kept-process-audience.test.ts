// Security: a bot box is fixed when its process starts, so every engine that keeps a process between turns must compare
// what the audience rule gives the box (procs.ts boxAudienceKey) before it reuses one (2026-12-22-01). The engines that
// keep one are read from who asks for an idle time, so a new one is held to this without being listed here.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const DRIVERS = dirname(fileURLToPath(import.meta.url));
/** Where an engine builds what its kept process is compared by, when that is not the file that asks for the idle time. */
const CONTRACT_IN: Readonly<Record<string, string>> = { "codex-warm.ts": "codex.ts", "pi-warm.ts": "pi-launch.ts" };

it("compares the box's audience in every engine that keeps a process between turns", () => {
  const read = (file: string) => readFileSync(join(DRIVERS, file), "utf8");
  const keeping = readdirSync(DRIVERS, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && file !== "session-idle.ts" && read(file).includes("sessionIdlePolicy("));
  expect(keeping.sort()).toEqual(expect.arrayContaining(["acp/core.ts", "claude.ts", "codex-warm.ts", "pi-warm.ts"]));
  expect(keeping.filter((file) => !/\bboxAudienceKey\([^)]/.test(read(CONTRACT_IN[file] ?? file))), "engines that reuse a process without comparing its box").toEqual([]);
});
