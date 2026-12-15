import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { describe, expect, it, vi } from "vitest";

import { serverModeBoxRefusal } from "./server-mode-box.ts";
import { RELEASE_BUILD_DEFINE, TEST_BOX_HOOK_ENV, isTestBuild, testBoxHook } from "./test-box-hook.ts";

/** Synthetic, high-entropy, and only ever in this file. */
const KEY = "TestOnly_bot-box-hook_0123456789abcdefABCDEF";
const SERVER = { DMZ_MODE: "server", [TEST_BOX_HOOK_ENV]: KEY };
const quiet = () => {};

/** An environment that fails the test if anything reads it. */
const unreadable = () => new Proxy({} as NodeJS.ProcessEnv, {
  get: (_target, name) => { throw new Error(`read ${String(name)}`); },
  has: (_target, name) => { throw new Error(`read ${String(name)}`); },
  ownKeys: () => { throw new Error("listed the env"); },
});

describe("the test build's fake box and broker", () => {
  it("names the key it reads DMZ_TEST_BOT_BOX_KEY", () => {
    expect(TEST_BOX_HOOK_ENV).toBe("DMZ_TEST_BOT_BOX_KEY");
  });

  it("is a test build when run from source", () => {
    expect(isTestBuild()).toBe(true);
  });

  it("refuses in a release build, even with the right key, and never reads the environment there", () => {
    const log = vi.fn();
    expect(testBoxHook(SERVER, { test: false }, log)).toBeNull();
    expect(testBoxHook(unreadable(), { test: false }, log)).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("refuses from source without the key, and with a short or malformed one", () => {
    const log = vi.fn();
    expect(testBoxHook({ DMZ_MODE: "server" }, { test: true }, log)).toBeNull();
    expect(testBoxHook({ ...SERVER, [TEST_BOX_HOOK_ENV]: "" }, { test: true }, log)).toBeNull();
    expect(testBoxHook({ ...SERVER, [TEST_BOX_HOOK_ENV]: "1" }, { test: true }, log)).toBeNull();
    expect(testBoxHook({ ...SERVER, [TEST_BOX_HOOK_ENV]: KEY.slice(0, 31) }, { test: true }, log)).toBeNull();
    expect(testBoxHook({ ...SERVER, [TEST_BOX_HOOK_ENV]: `${KEY.slice(0, 31)} ` }, { test: true }, log)).toBeNull();
    expect(testBoxHook({ ...SERVER, [TEST_BOX_HOOK_ENV]: `${KEY}/` }, { test: true }, log)).toBeNull();
    expect(testBoxHook({ ...SERVER, [TEST_BOX_HOOK_ENV]: `${KEY}=` }, { test: true }, log)).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("gives the fakes from source with the right key, and they meet the four conditions on any machine", async () => {
    const hook = testBoxHook(SERVER, { test: true }, quiet);
    expect(hook).not.toBeNull();
    expect(await serverModeBoxRefusal({
      platform: hook!.box.platform, env: SERVER, argv: [],
      detect: hook!.box.detect, selfTest: hook!.box.selfTest, openBroker: hook!.broker.open,
    })).toBeNull();
    // The operator's own switch-off is still refused: the hook fakes the box, not the operator's choice.
    expect(await serverModeBoxRefusal({
      platform: hook!.box.platform, env: { ...SERVER, DMZ_BOT_BOX: "0" }, argv: [],
      detect: hook!.box.detect, selfTest: hook!.box.selfTest, openBroker: hook!.broker.open,
    })).toMatchObject({ code: "not-required" });
  });

  it("says loudly in the log, once, that the box and the broker are fake, without the key", () => {
    const log = vi.fn();
    testBoxHook(SERVER, { test: true }, log);
    expect(log).toHaveBeenCalledOnce();
    const line = String(log.mock.calls[0]![0]);
    expect(line).toMatch(/FAKE/);
    expect(line).toMatch(/bot box/i);
    expect(line).toMatch(/broker/i);
    expect(line).toMatch(/test/i);
    expect(line).not.toContain(KEY);
  });

  it("is gone from a release bundle: built with the release mark, the hook returns null and the key's name is not in it", async () => {
    // As the server's start would use it: the hook and the build's mark, nothing else.
    const bundled = await build({
      stdin: { contents: 'export { isTestBuild, testBoxHook } from "./test-box-hook.ts";', resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts" },
      bundle: true, platform: "node", format: "esm", write: false,
      minifyWhitespace: true, minifySyntax: true, define: RELEASE_BUILD_DEFINE,
    });
    const code = bundled.outputFiles[0]!.text;
    expect(code).not.toContain(TEST_BOX_HOOK_ENV);
    const released = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`) as typeof import("./test-box-hook.ts");
    expect(released.isTestBuild()).toBe(false);
    expect(released.testBoxHook(SERVER, { test: released.isTestBuild() }, quiet)).toBeNull();
  });

  it("is marked as release by the server bundle", () => {
    const script = readFileSync(fileURLToPath(new URL("../../scripts/bundle-server.mjs", import.meta.url)), "utf8");
    expect(script).toMatch(/import \{ RELEASE_BUILD_DEFINE \} from "\.\.\/server\/bot-box\/test-box-hook\.ts";/);
    // The build of server/index.ts, the one that starts a server, carries the mark.
    const serverBuild = script.slice(script.indexOf("entryPoints: ENTRY_POINTS"), script.indexOf("entryPoints: STANDALONE_ENTRIES"));
    expect(serverBuild).toContain("define: RELEASE_BUILD_DEFINE");
  });
});
