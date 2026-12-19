// 2026-12-14-26, 4b.2: the guard that nothing of the desktop's parent returns to the server: the variable the desktop set, its managed flag
// and the port to its parent. Only the files that refuse the variable at start, and this one, may name them.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const NAMES = /DMZ_DESKTOP_PARENT|DESKTOP_MANAGED|desktopManaged|parent-port|desktopParent|utilityParentPort/;
/** The refusal at start names the variable so the message can tell the operator what to remove. */
const MAY_NAME_IT = new Set([
  "scripts/testing/desktop-removed-ratchet.test.ts",
  "server/identity/server-mode.ts",
  "server/identity/server-mode.test.ts",
  "server/identity/desktop-token.e2e.test.ts",
  "server/bot-box/env.test.ts",
  "server/identity/cli.test.ts",
  "server/identity/server-mode.e2e.test.ts",
  "scripts/smoke-packaged-server.mjs",
]);
const SCANNED = /^(server|shared|scripts)\/.*\.(ts|tsx|mts|mjs|cjs|js)$/;

describe("the desktop's parent is gone from the server", () => {
  it("is named only where the start refuses it", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "scripts"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
    const found = files
      .filter((file) => SCANNED.test(file) && !MAY_NAME_IT.has(file))
      .flatMap((file) => {
        const hits = readFileSync(join(ROOT, file), "utf8").split("\n").filter((line) => NAMES.test(line)).length;
        return hits ? [`${file}: ${hits}`] : [];
      });
    expect(found).toEqual([]);
  });
});
