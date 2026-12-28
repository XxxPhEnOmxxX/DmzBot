import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { removeTempDir } from "./cleanup.ts";
import { requireUiBrowser } from "./required-browser.ts";

const dir = mkdtempSync(join(tmpdir(), "dmz-required-browser-"));
const driver = join(dir, "agent-browser"), chrome = join(dir, "chrome"), nowhere = join(dir, "nowhere");
for (const file of [driver, chrome]) writeFileSync(file, "");
afterAll(() => removeTempDir(dir));

const paths = { DMZ_AGENT_BROWSER_PATH: driver, AGENT_BROWSER_EXECUTABLE_PATH: chrome };

describe("a run that must drive a real browser", () => {
  it("changes nothing unless it is asked for", () => {
    const env: NodeJS.ProcessEnv = {};
    requireUiBrowser(env, true);
    expect(env).toEqual({});
  });

  it("turns on every screen test, those that wait for DMZ_UI_E2E included", () => {
    const env: NodeJS.ProcessEnv = { DMZ_UI_REQUIRED: "1", ...paths };
    requireUiBrowser(env, false);
    expect(env.DMZ_UI_E2E).toBe("1");
  });

  it.each(Object.keys(paths))("names %s when it is missing or leads nowhere", (name) => {
    for (const value of [undefined, " ", nowhere, dir]) {
      expect(() => requireUiBrowser({ DMZ_UI_REQUIRED: "1", ...paths, [name]: value }, false)).toThrow(name);
    }
  });

  it("refuses a run as root that leaves Chrome's sandbox on, where Chrome does not start", () => {
    expect(() => requireUiBrowser({ DMZ_UI_REQUIRED: "1", ...paths }, true)).toThrow("DMZ_BROWSER_SANDBOX=0");
    expect(() => requireUiBrowser({ DMZ_UI_REQUIRED: "1", ...paths, DMZ_BROWSER_SANDBOX: "0" }, true)).not.toThrow();
  });

  it("fails the whole vitest run instead of skipping the screen test", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const env = { ...process.env, DMZ_UI_REQUIRED: "1", DMZ_UI_E2E: "", ...paths, DMZ_AGENT_BROWSER_PATH: nowhere };
    const run = spawnSync(process.execPath, [join(root, "node_modules/vitest/vitest.mjs"), "run", "scripts/testing/model-switch-ui.e2e.test.ts"], { cwd: root, env, encoding: "utf8" });
    expect(run.status).not.toBe(0);
    expect(run.stdout + run.stderr).toContain(`DMZ_AGENT_BROWSER_PATH leads nowhere: ${nowhere}`);
  }, 60_000);
});
