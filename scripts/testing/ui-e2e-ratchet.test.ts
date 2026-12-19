// Every screen test (one that names DMZ_UI_E2E or is a *.ui.e2e.test.ts) skips without a browser, so a test missing
// from the CI lists passes everywhere and never runs. Each one must be a file the ui-smoke or browser-identity job
// runs (JOB_TESTS in scripts/ci-scope.mjs, which ci-scope.test.ts holds equal to ci.yml), or sit in EXEMPT with its reason.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JOB_TESTS } from "../ci-scope.mjs";

const ROOT = new URL("../../", import.meta.url);

const EXEMPT: Record<string, string> = {
  "scripts/testing/sidebar-attention-ui.e2e.test.ts": "joins the ui-smoke list with step 6.6 of 2026-12-14-26, which owns ci.yml and ci-scope.mjs",
  "scripts/testing/model-switch-ui.e2e.test.ts": "o 6.6 o põe no ui-smoke, junto de ci.yml e ci-scope.mjs, que são dele",
  "scripts/testing/delete-pending-approval-ui.e2e.test.ts": "o 6.6 o põe no ui-smoke, junto de ci.yml e ci-scope.mjs, que são dele",
  "server/themes.ui.e2e.test.ts": "needs DMZ_UI_CHROMIUM, DMZ_UI_PLAYWRIGHT_CORE and a vite build (DMZ_UI_DIST), not the agent-browser the CI jobs install",
};

const SELF = "scripts/testing/ui-e2e-ratchet.test.ts";
const RUNNING_JOBS = ["ui-smoke", "browser-identity"] as const;

function screenTests(): string[] {
  const files = execFileSync("git", ["ls-files", "--", "*.test.ts"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  return files.filter((file) => file !== SELF && (file.includes(".ui.e2e.test.") || /DMZ_UI_E2E/.test(readFileSync(new URL(file, ROOT), "utf8")))).sort();
}

const runs = (file: string) => RUNNING_JOBS.some((job) => JOB_TESTS[job].some((filter) => file.includes(filter)));

describe("screen tests run in CI", () => {
  const tests = screenTests();

  it("finds the screen tests", () => {
    expect(tests.length).toBeGreaterThan(30);
  });

  it("runs every screen test in the ui-smoke or browser-identity job, or exempts it with a reason", () => {
    expect(tests.filter((file) => !runs(file) && !(file in EXEMPT))).toEqual([]);
  });

  it("keeps an exemption only for a screen test the jobs do not run", () => {
    expect(Object.keys(EXEMPT).filter((file) => !tests.includes(file) || runs(file))).toEqual([]);
    for (const reason of Object.values(EXEMPT)) expect(reason.length).toBeGreaterThan(10);
  });
});
