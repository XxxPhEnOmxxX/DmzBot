// The two switches a test build's fixtures have over personal connections, and their refusal everywhere else.
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { describe, expect, it, vi } from "vitest";

import { isTestBuild, RELEASE_BUILD_DEFINE, TEST_BOX_HOOK_ENV } from "./bot-box/test-box-hook.ts";
import { testPersonalConnections } from "./personal-connections-test-hook.ts";

const KEY = "TestOnly_bot-box-hook_0123456789abcdefABCDEF";
const env = (extra: Record<string, string>) => ({ [TEST_BOX_HOOK_ENV]: KEY, ...extra });
const quiet = () => {};

describe("a test fixture's switches over personal connections", () => {
  it("are nothing unasked: a fixture runs the rules a release runs", () => {
    expect(testPersonalConnections(env({}), { test: true }, quiet)).toBeNull();
    expect(testPersonalConnections(env({ DMZ_TEST_COMPANY_APPS: "yes" }), { test: true }, quiet)).toBeNull();
  });

  it("are the company's apps as before, or a box that passed, and say so in the log", () => {
    const log = vi.fn();
    expect(testPersonalConnections(env({ DMZ_TEST_COMPANY_APPS: "1" }), { test: true }, log)).toBe("company");
    expect(testPersonalConnections(env({ DMZ_TEST_PERSONAL_BOX: "1" }), { test: true }, log)).toBe("fake-box");
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.join(" ")).toMatch(/TEST/);
    expect(log.mock.calls.join(" ")).not.toContain(KEY);
  });

  it("are refused without the test build's box key, and in a release build", () => {
    for (const name of ["DMZ_TEST_COMPANY_APPS", "DMZ_TEST_PERSONAL_BOX"]) {
      expect(testPersonalConnections({ [name]: "1" }, { test: true }, quiet)).toBeNull();
      expect(testPersonalConnections(env({ [name]: "1" }), { test: false }, quiet)).toBeNull();
    }
  });

  it("are gone from a release bundle, names and all", async () => {
    const bundled = await build({
      stdin: { contents: 'export { testPersonalConnections } from "./personal-connections-test-hook.ts";', resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts" },
      bundle: true, platform: "node", format: "esm", write: false,
      minifyWhitespace: true, minifySyntax: true, define: RELEASE_BUILD_DEFINE,
    });
    const code = bundled.outputFiles[0]!.text;
    expect(code).not.toMatch(/DMZ_TEST_COMPANY_APPS|DMZ_TEST_PERSONAL_BOX/);
    const released = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as typeof import("./personal-connections-test-hook.ts");
    expect(released.testPersonalConnections(env({ DMZ_TEST_COMPANY_APPS: "1" }), { test: isTestBuild() }, quiet)).toBeNull();
  });
});
