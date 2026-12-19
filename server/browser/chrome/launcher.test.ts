import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const writes = vi.hoisted(() => ({ refused: false }));
vi.mock("./wrapper.ts", async (original) => {
  const actual = await original<typeof import("./wrapper.ts")>();
  const writeLauncher: typeof actual.writeLauncher = (...args) => {
    if (writes.refused) throw new Error("no space left on device");
    actual.writeLauncher(...args);
  };
  return { ...actual, writeLauncher };
});

import { removeTempDir } from "../../testing/cleanup.ts";
import type { ChromeIdentity } from "./identity.ts";
import { chromeForTestingPin } from "./install.ts";
import { BoxRequiredError } from "../../bot-box/box.ts";
import { ChromeLauncher, runsLauncher } from "./launcher.ts";
import { chromeHost } from "./resolve.ts";
import type { IdentitySidecars } from "./sidecar.ts";

const folders: string[] = [];
afterAll(async () => { for (const folder of folders) await removeTempDir(folder); });

const identity = (major: string, brand = "Google Chrome"): ChromeIdentity => ({
  userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
  userAgentMetadata: {
    brands: [{ brand, version: major }, { brand: "Chromium", version: major }], fullVersionList: [{ brand, version: `${major}.0.1.2` }, { brand: "Chromium", version: `${major}.0.1.2` }],
    fullVersion: `${major}.0.1.2`, platform: "macOS", platformVersion: "26.3.1", architecture: "arm", model: "", mobile: false, bitness: "64", wow64: false, formFactors: ["Desktop"],
  },
});

/** A Mac whose LaunchServices knows a Google Chrome in a temporary folder, or none. */
function mac(options: { chrome?: boolean; env?: NodeJS.ProcessEnv } = {}) {
  const root = mkdtempSync(join(tmpdir(), "dmz-launcher-"));
  folders.push(root);
  const app = join(root, "Google Chrome.app");
  const chrome = posix.join(app, "Contents/MacOS/Google Chrome");
  if (options.chrome !== false) {
    mkdirSync(dirname(chrome), { recursive: true });
    writeFileSync(chrome, "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(app, "Contents", "Info.plist"), "<plist>155.0.1.2</plist>");
  }
  const dataDir = join(root, "data");
  const env = { HOME: root, ...options.env };
  // Only this folder exists for the launcher: the machine running the test may have a Google Chrome of its own.
  const inside = (path: string) => path.startsWith(root) || path.startsWith(options.env?.DMZ_CHROME_PATH ?? "\0");
  const real = chromeHost({ dataDir, env, platform: "darwin", arch: "arm64" });
  const host = { ...real, exists: (path: string) => inside(path) && existsSync(path), list: (folder: string) => inside(folder) ? real.list(folder) : [], appForBundleId: () => options.chrome === false ? null : app };
  return { root, app, chrome, dataDir, env, host };
}

function sidecars() {
  return { ensure: vi.fn(async () => {}), forget: vi.fn(), attached: () => false } as unknown as IdentitySidecars & { ensure: ReturnType<typeof vi.fn>; forget: ReturnType<typeof vi.fn> };
}

function launcher(machine: ReturnType<typeof mac>, overrides: Partial<ConstructorParameters<typeof ChromeLauncher>[0]> = {}) {
  return new ChromeLauncher({
    dataDir: machine.dataDir, env: machine.env, platform: "darwin", arch: "arm64", host: machine.host, engine: () => ({ managed: true }),
    calibrate: vi.fn(async () => identity("155")), screen: async () => ({ width: 1440, height: 900 }), sidecars: sidecars(), log: () => {},
    install: async () => { throw new Error("offline"); },
    // A Mac's launcher is a shell script, which a Windows machine running this test cannot start.
    ...(process.platform === "win32" ? { checkLauncher: async () => {} } : {}),
    ...overrides,
  });
}

describe("the Chrome launcher", () => {
  it.skipIf(process.platform === "win32")("counts a launcher check that only ran out of time as running, and still refuses one that fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "dmz-launcher-check-"));
    folders.push(root);
    const slow = join(root, "slow.sh"), failing = join(root, "failing.sh");
    // A Cloud machine just after a restart: the launcher starts but answers late.
    writeFileSync(slow, "#!/bin/sh\nexec sleep 5\n", { mode: 0o755 });
    writeFileSync(failing, "#!/bin/sh\nexit 3\n", { mode: 0o755 });
    await expect(runsLauncher(slow, process.env, 200)).resolves.toBeUndefined();
    await expect(runsLauncher(failing, process.env, 5_000)).rejects.toThrow(/the browser launcher does not run here/);
    chmodSync(slow, 0o644);
    await expect(runsLauncher(slow, process.env, 5_000)).rejects.toThrow(/the browser launcher does not run here/);
  });

  it.skipIf(process.platform === "win32")("downloads no second Chrome on the server image: the Chrome engine runs the Chrome the image names", async () => {
    const root = mkdtempSync(join(tmpdir(), "dmz-launcher-"));
    folders.push(root);
    const imageChrome = join(root, "opt", "dmzbot-browser", "chrome");
    mkdirSync(dirname(imageChrome), { recursive: true });
    writeFileSync(imageChrome, "#!/bin/sh\n", { mode: 0o755 });
    const dataDir = join(root, "data");
    // The image's ENV (Dockerfile runtime stage), on linux/x64, where Chrome for Testing has a pin to download.
    const env = { HOME: root, AGENT_BROWSER_EXECUTABLE_PATH: imageChrome };
    expect(chromeForTestingPin("linux", "x64")).not.toBeNull();
    const real = chromeHost({ dataDir, env, platform: "linux", arch: "x64", enginePath: () => "/usr/local/bin:/usr/bin:/bin" });
    const host = { ...real, exists: (path: string) => path.startsWith(root) && existsSync(path), list: (folder: string) => folder.startsWith(root) ? real.list(folder) : [] };
    const install = vi.fn(async () => { throw new Error("no download on the image"); });
    const common = { dataDir, env, platform: "linux" as const, arch: "x64", host, install, calibrate: async () => identity("158", "Not_A Brand"), screen: async () => ({ width: 1440, height: 900 }), sidecars: sidecars(), log: () => {}, checkLauncher: async () => {} };
    // DmzBot's own driver (server/browser/engines.ts: no wrapper, a managed engine).
    const own = new ChromeLauncher({ ...common, engine: () => ({ managed: true }), wrapper: false });
    expect(await own.binary()).toMatchObject({ path: imageChrome, source: "named" });
    expect(install).not.toHaveBeenCalled();
    expect(existsSync(join(dataDir, "tools", "chrome"))).toBe(false);
  });
});

describe("the launchers in server mode", () => {
  it("leaves agent-browser's launcher inert: no Chrome prepared for it, nothing added to its environment", async () => {
    const machine = mac({ env: { DMZ_MODE: "server" } });
    const calibrate = vi.fn(async () => identity("155"));
    const value = launcher(machine, { calibrate });
    const plan = value.plan();
    expect(plan).toMatchObject({ kind: "legacy" });
    expect(plan.kind === "legacy" ? plan.reason : "").toMatch(/agent-browser is off in server mode/);
    expect(value.env()).toEqual({});
    value.start();
    await value.prepare();
    expect(calibrate).not.toHaveBeenCalled();
  });

  it("keeps the Chrome engine's own launcher, which writes no launcher for agent-browser", () => {
    const machine = mac({ env: { DMZ_MODE: "server" } });
    expect(launcher(machine, { wrapper: false }).plan().kind).not.toBe("legacy");
  });

  it("reads a Chrome's identity in the box too: a box required and missing refuses it before any Chrome starts", async () => {
    const machine = mac({ env: { DMZ_MODE: "server" } });
    const asked: number[] = [];
    const value = launcher(machine, { wrapper: false, calibrate: undefined, chromeBox: (fd) => { asked.push(fd); throw new BoxRequiredError("no-bwrap"); } });
    await expect(value.binary()).rejects.toThrow(/requires the bots' sandbox/);
    expect(asked).toHaveLength(1);
  });
});
