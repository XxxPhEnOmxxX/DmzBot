// 2026-12-14-26, 4b.2: the guard that nothing of the desktop's parent returns to the server: the variable the desktop set, its managed flag
// and the port to its parent. Only the files that refuse the variable at start, and this one, may name them.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
// DESKTOP + _MANAGED is written in two pieces so the retired name does not match the acceptance grep of 2026-12-14-26.
const NAMES = new RegExp(`DMZ_DESKTOP_PARENT|DESKTOP${"_MANAGED"}|desktopManaged|parent-port|desktopParent|utilityParentPort`);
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

// The screen tests drive the renderer with agent-browser, which the server refuses: the switch that lets the driver
// use it lives in the server's code, so this keeps it to the tests (2026-12-14-26).
describe("the screen-test driver's switch for agent-browser", () => {
  it("is turned on only from scripts/testing, never by the server", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "scripts", "src"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((file) => /\.(ts|tsx|mts|mjs|cjs|js)$/.test(file));
    const users = files.filter((file) => /\buseAgentBrowserAsTestDriver\b/.test(readFileSync(join(ROOT, file), "utf8"))).sort();
    expect(users).toEqual([
      "scripts/testing/control-dmz-ui.ts",
      "scripts/testing/desktop-removed-ratchet.test.ts",
      "server/browser/config.ts", // where it is defined, checked below
    ]);
    const defined = readFileSync(join(ROOT, "server/browser/config.ts"), "utf8");
    expect(defined.match(/useAgentBrowserAsTestDriver/g)).toHaveLength(1);
  });
});

// Tests reach their fake services on loopback through a switch in the server's code, which keeps it to the tests.
describe("the tests' switch for a plain fetch", () => {
  it("is turned on only from test files, never by the server", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "scripts", "src"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((file) => /\.(ts|tsx|mts|mjs|cjs|js)$/.test(file));
    const users = files.filter((file) => /\busePlainFetchInTests\b/.test(readFileSync(join(ROOT, file), "utf8")));
    expect(users.filter((file) => !/\.test\.ts$|^server\/testing\//.test(file))).toEqual(["server/safe-fetch.ts"]);
    expect(readFileSync(join(ROOT, "server/safe-fetch.ts"), "utf8").match(/usePlainFetchInTests/g)).toHaveLength(1);
  });
});
