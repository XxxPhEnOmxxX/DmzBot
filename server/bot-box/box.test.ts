import { spawnSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { BotBox, BoxRequiredError, runningBoxes, BoxRunner, BOX_EGRESS_PORT, boxGateOptions, flyApiPrivate, writeSeccompFile } from "./box.ts";
import { keyringDenied, KEYRING_PROBES, processStart, seesProcess } from "./box-probe.ts";
import { procHidepid } from "./hidepid.ts";
import { previewBoxes } from "./preview.ts";
import { boxUploadsDir, visibleInBox } from "./plan.ts";
import { DENIED_SYSCALLS, seccompBytes, seccompSupported } from "./seccomp.ts";
import { engineInstallRoots, npmEnginesPrefix } from "../engine-roots.ts";
import { spawnCli } from "../procs.ts";
import { waitForExit } from "../procs.ts";

const bridge = { socat: "/usr/bin/socat", bridgeScript: "/app/dist-server/bot-box/box-bridge.js", node: "/usr/local/bin/node" };

describe("BoxRunner.wrap", () => {
  const setup = { dataDir: "/data/.dmzbot", home: "/data", codeRoots: ["/app"], engineRoots: engineInstallRoots("/data/.dmzbot"), bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: "/data/.dmzbot/box/egress.sock" }, { name: "harness", port: 8799, socket: "/data/.dmzbot/box/harness.sock" }] };

  // An engine installed in the app's npm prefix: the absolute path the driver resolved, or the bare name looked up on the
  // PATH it was handed (the prefix's bin first), both read through the bin link's relative target.
  it.skipIf(process.platform === "win32")("an engine DmzBot installed runs inside: its path, the bin folder on PATH and the package the link points at are there, read-only", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() });
    const bin = join(npmEnginesPrefix(setup.dataDir), "bin");
    const target = join(bin, "..", "lib", "node_modules", "opencode-ai", "bin", "opencode.exe");
    for (const command of [join(bin, "opencode"), "opencode"]) {
      const wrapped = runner.wrap({ command, args: ["acp"], cwd: "/data/.dmzbot/task-workspaces/b1/t1", env: { PATH: `${bin}:/usr/local/bin:/usr/bin`, HOME: "/data" } });
      const inner = wrapped.args.slice(wrapped.args.indexOf("--") + 1);
      expect(inner.slice(-2)).toEqual([command, "acp"]);
      expect(wrapped.env.PATH!.split(":")[0]).toBe(bin);
      const resolved = command.startsWith("/") ? command : join(wrapped.env.PATH!.split(":").find((dir) => visibleInBox(wrapped.plan, dir) !== "none")!, command);
      expect(resolved).toBe(join(bin, "opencode"));
      expect(visibleInBox(wrapped.plan, resolved)).toBe("ro");
      expect(visibleInBox(wrapped.plan, target)).toBe("ro");
    }
  });

  it("runs the engine under bwrap with the plan, the allow-listed environment and the proxy pointed at the gate", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(["COMPOSIO_API_KEY"]) });
    const wrapped = runner.wrap({
      command: "/usr/local/bin/claude", args: ["-p", "--output-format", "stream-json"], cwd: "/data/.dmzbot/task-workspaces/b1/t1",
      env: { PATH: "/usr/bin", HOME: "/data", ANTHROPIC_API_KEY: "k", COMPOSIO_API_KEY: "c", DMZ_CLOUD_BOOTSTRAP_SECRET: "s", RANDOM_SECRET: "r" },
    });
    expect(wrapped.command).toBe("/usr/bin/bwrap");
    expect(wrapped.args.slice(0, 3)).toEqual(["--ro-bind", "/usr", "/usr"]);
    const separator = wrapped.args.indexOf("--");
    expect(wrapped.args.slice(separator + 1, separator + 3)).toEqual(["/bin/sh", "-c"]);
    expect(wrapped.args.slice(-4)).toEqual(["/usr/local/bin/claude", "-p", "--output-format", "stream-json"]);
    expect(wrapped.env).toEqual({
      PATH: "/usr/bin", HOME: "/data", ANTHROPIC_API_KEY: "k",
      HTTPS_PROXY: `http://127.0.0.1:${BOX_EGRESS_PORT}`, HTTP_PROXY: `http://127.0.0.1:${BOX_EGRESS_PORT}`, https_proxy: `http://127.0.0.1:${BOX_EGRESS_PORT}`, http_proxy: `http://127.0.0.1:${BOX_EGRESS_PORT}`,
      NO_PROXY: "127.0.0.1,localhost,::1,[::1]", no_proxy: "127.0.0.1,localhost,::1,[::1]",
    });
    expect(wrapped.plan.botId).toBe("b1");
  });

  it("makes the uploads folder of a turn in its bot's own folder before the box starts, so a later turn's upload shows in a running box", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-box-uploads-"));
    try {
      const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup: { ...setup, dataDir }, denyEnv: new Set() });
      runner.wrap({ command: "/usr/local/bin/claude", args: [], cwd: join(dataDir, "workspaces", "b1"), botId: "b1", conversationFolder: join(dataDir, "task-workspaces", "b1", "t1"), env: { PATH: "/usr/bin" } });
      expect(existsSync(boxUploadsDir(dataDir, "b1", "t1"))).toBe(true);
      expect(existsSync(boxUploadsDir(dataDir, "b1", "t2"))).toBe(false);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("enables Node's environment proxy for the Node SDK engines on the isolated network", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() });
    for (const engine of ["commandCodeAgent", "grokBuild"]) {
      const request = { command: engine, args: ["acp"], engine, env: {} };
      expect(runner.wrap(request).env).toMatchObject({
        NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: `http://127.0.0.1:${BOX_EGRESS_PORT}`,
      });
      expect(runner.wrap({ ...request, net: "shared" }).env.NODE_USE_ENV_PROXY).toBeUndefined();
    }
  });

  it("a shared-network box gets no proxy and no bridge", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() });
    const wrapped = runner.wrap({ command: "/opt/chrome", args: ["--headless"], env: { PATH: "/usr/bin" }, net: "shared" });
    expect(wrapped.env).toEqual({ PATH: "/usr/bin" });
    expect(wrapped.args.slice(wrapped.args.indexOf("--") + 1)).toEqual(["/opt/chrome", "--headless"]);
  });

  // The box's paths are POSIX paths inside it, which Windows' path module would write with drive letters and backslashes.
  it.skipIf(process.platform === "win32")("a relay is bound in and dialed by the Node bridge, even where socat bridges the gates; a shared-network box has none", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() });
    const relay = "/data/.dmzbot/box/relay-ab12.sock";
    const wrapped = runner.wrap({ command: "/data/.dmzbot/tools/agy", args: ["--uid="], env: { PATH: "/usr/bin" }, relay });
    expect(wrapped.args.join(" ")).toContain(`--bind ${relay} /run/dmz/relay.sock`);
    const inner = wrapped.args.slice(wrapped.args.indexOf("--") + 1);
    expect(inner).toEqual([bridge.node, bridge.bridgeScript, "--bridge=3128=/run/dmz/egress.sock", "--bridge=8799=/run/dmz/harness.sock", "--relay=/run/dmz/relay.sock", "--", "/data/.dmzbot/tools/agy", "--uid="]);
    const shared = runner.wrap({ command: "/opt/chrome", args: [], env: {}, net: "shared", relay });
    expect(shared.args).not.toContain(relay);
    expect(shared.args.slice(shared.args.indexOf("--") + 1)).toEqual(["/opt/chrome"]);
  });

  it("starts the Node bridge as Node when the server itself is Electron", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge: { ...bridge, socat: null }, setup, denyEnv: new Set() });
    const socatRunner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() });
    const versions = process.versions as Record<string, string | undefined>;
    const previous = versions.electron;
    const setElectron = (value: string | undefined) => Object.defineProperty(process.versions, "electron", { value, configurable: true, writable: true, enumerable: true });
    expect(runner.wrap({ command: "claude", args: [], env: {} }).env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    setElectron("43.8.13");
    try {
      expect(runner.wrap({ command: "claude", args: [], env: {} }).env.ELECTRON_RUN_AS_NODE).toBe("1");
      // socat bridges are a shell per bridge, and a shared network has no bridge at all: neither runs this process's runtime.
      expect(socatRunner.wrap({ command: "claude", args: [], env: {} }).env.ELECTRON_RUN_AS_NODE).toBeUndefined();
      expect(runner.wrap({ command: "claude", args: [], env: {}, net: "shared" }).env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    } finally {
      setElectron(previous);
    }
    expect(runner.wrap({ command: "claude", args: [], env: {} }).env.ELECTRON_RUN_AS_NODE).toBeUndefined();
  });

  it("the env-all mutation hands over the whole environment (so the self-check can prove the allow-list)", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup: { ...setup, mutate: new Set(["env-all" as const]) }, denyEnv: new Set() });
    expect(runner.wrap({ command: "x", args: [], env: { DMZ_CLOUD_BOOTSTRAP_SECRET: "s", EMPTY: undefined } }).env).toMatchObject({ DMZ_CLOUD_BOOTSTRAP_SECRET: "s" });
  });
});

describe("the box's hardening (T0c)", () => {
  it("hands each box the seccomp filter on descriptor 3, and the no-seccomp mutation leaves it out", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-seccomp-"));
    const file = join(dir, "seccomp.bpf");
    writeFileSync(file, seccompBytes());
    const setup = { dataDir: "/data/.dmzbot", home: "/data", codeRoots: ["/app"], engineRoots: [], bridges: [] };
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(), seccompFile: file });
    const wrapped = runner.wrap({ command: "/usr/bin/x", args: [], env: {} });
    expect(wrapped.args).toContain("--seccomp");
    expect(wrapped.args[wrapped.args.indexOf("--seccomp") + 1]).toBe("3");
    expect(wrapped.extraFds).toHaveLength(1);
    expect(readFileSync(wrapped.extraFds[0]!)).toEqual(seccompBytes());
    for (const fd of wrapped.extraFds) closeSync(fd);
    const mutated = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup: { ...setup, mutate: new Set(["no-seccomp" as const]) }, denyEnv: new Set(), seccompFile: file });
    const plain = mutated.wrap({ command: "/usr/bin/x", args: [], env: {} });
    expect(plain.args).not.toContain("--seccomp");
    expect(plain.extraFds).toEqual([]);
    const none = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() }).wrap({ command: "/usr/bin/x", args: [], env: {} });
    expect(none.extraFds).toEqual([]);
    expect(writeSeccompFile(dir)).toBe(process.platform === "linux" && process.arch === "x64" ? file : null);
    expect(DENIED_SYSCALLS.length).toBeGreaterThan(30);
    rmSync(dir, { recursive: true, force: true });
  });

  it("gives the filter file 0600 even when a looser file is already there", () => {
    // writeFileSync's mode applies only when it creates the file, so this is the case that used to slip through.
    if (process.platform === "win32" || !seccompSupported()) return;
    const dir = mkdtempSync(join(tmpdir(), "dmz-seccomp-mode-"));
    const file = join(dir, "seccomp.bpf");
    writeFileSync(file, "a stale filter");
    chmodSync(file, 0o644);
    expect(writeSeccompFile(dir)).toBe(file);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file)).toEqual(seccompBytes());
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads the host's hidepid and Fly's socket folder mode", () => {
    expect(procHidepid(() => "proc /proc proc rw,nosuid,nodev,noexec,relatime,hidepid=invisible 0 0\n")).toBe(true);
    expect(procHidepid(() => "proc /proc proc rw,nosuid,nodev,noexec,relatime,hidepid=2 0 0\n")).toBe(true);
    expect(procHidepid(() => "proc /proc proc rw,nosuid,nodev,noexec,relatime 0 0\n")).toBe(false);
    expect(procHidepid(() => { throw new Error("no /proc"); })).toBe(false);
    expect(flyApiPrivate(() => ({ mode: 0o40700 }))).toBe(true);
    expect(flyApiPrivate(() => ({ mode: 0o40755 }))).toBe(false);
    expect(flyApiPrivate(() => { throw new Error("absent"); })).toBe(true);
  });
});

describe("BotBox", () => {
  const dirs: string[] = [];
  const boxes: BotBox[] = [];
  afterEach(async () => {
    for (const box of boxes.splice(0)) await box.stop();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const temp = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-box-")); dirs.push(dir); return dir; };

  it("off: wraps nothing and reports why", async () => {
    const box = new BotBox();
    boxes.push(box);
    const lines: string[] = [];
    expect((await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: {}, log: (line) => lines.push(line) })).box).toBe("off");
    expect(box.wrap({ command: "claude", args: [], env: {} })).toBeNull();
    expect(box.report()).toMatchObject({ box: "off", reason: "not-cloud", checks: null, bridge: null, boxed: 0, refused: { egress: 0, harness: 0 }, broker: { on: false, tokens: 0, forwarded: 0, refused: 0, unbrokered: [] }, hardening: { seccomp: "off", denied: 0 } });
    expect(lines).toEqual(["bot box: off (not-cloud)"]);
    expect(existsSync(join(dirs[0]!, "box"))).toBe(false);
  });

  // On, the box's gates listen on unix sockets, which Windows refuses at a file path; the box runs only on a Linux Cloud
  // home (detect.ts says "not-linux" anywhere else), and "off" above is what Windows gets.
  it.skipIf(process.platform === "win32")("on: opens the two gates under the data folder, wraps every spawn and counts them", async () => {
    const box = new BotBox();
    boxes.push(box);
    const dataDir = temp();
    const lines: string[] = [];
    const detection = await box.start({
      dataDir, home: temp(), port: 8799, denyEnv: new Set(), env: {}, log: (line) => lines.push(line),
      detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }),
    });
    expect(detection.box).toBe("bwrap");
    expect(existsSync(join(dataDir, "box", "egress.sock"))).toBe(true);
    expect(existsSync(join(dataDir, "box", "harness.sock"))).toBe(true);
    expect(existsSync(join(dataDir, "box", "broker.sock"))).toBe(true);
    expect(box.broker()?.port).toBe(18080);
    const wrapped = box.wrap({ command: "/usr/bin/codex", args: ["app-server"], env: { PATH: "/usr/bin" } })!;
    expect(wrapped.command).toBe("/usr/bin/bwrap");
    expect(wrapped.args).toContain(join(dataDir, "box", "harness.sock"));
    expect(wrapped.args).toContain("/run/dmz/harness.sock");
    expect(wrapped.args).toContain("/run/dmz/broker.sock");
    // A process with no key keeps the token, which only names it to the egress gate.
    expect(box.report()).toMatchObject({ box: "bwrap", bridge: "node", boxed: 1, checks: null, broker: { on: true, tokens: 1 } });
    wrapped.release();
    expect(box.report().broker.tokens).toBe(0);
    // A key becomes a token bound to this process; releasing it (the process exit) revokes it.
    const keyed = box.wrap({ command: "/usr/local/bin/claude", args: [], cwd: join(dataDir, "task-workspaces", "b1", "t1"), env: { PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-ant-real" } })!;
    expect(keyed.token).toMatch(/^dmz_t0_[a-f0-9]{48}$/);
    expect(keyed.env.ANTHROPIC_API_KEY).toBe(keyed.token);
    expect(keyed.env.ANTHROPIC_BASE_URL).toBe(`http://127.0.0.1:18080/b/${keyed.token}/anthropic`);
    expect(JSON.stringify(keyed.env)).not.toContain("sk-ant-real");
    expect(keyed.unbrokered).toEqual([]);
    expect(box.report().broker).toMatchObject({ on: true, tokens: 1, unbrokered: [] });
    keyed.release();
    expect(box.report().broker.tokens).toBe(0);
    box.noteChecks({ passed: 20, total: 21, failed: ["egress-public-allowed"], at: 1 });
    expect(box.report().checks).toEqual({ passed: 20, total: 21, failed: ["egress-public-allowed"], at: 1 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^bot box: on \(bubblewrap, node bridges, credential broker, seccomp (on|unsupported here)\)$/);
    const relay = (await box.openRelay())!;
    expect(relay.socketPath.startsWith(join(dataDir, "box", "relay-"))).toBe(true);
    expect(existsSync(relay.socketPath)).toBe(true);
    relay.close();
    expect(existsSync(relay.socketPath)).toBe(false);
  });

  it("required but unable to start: refuses every spawn it would wrap, says why, and tells the admin", async () => {
    const box = new BotBox();
    boxes.push(box);
    const lines: string[] = [];
    const detection = await box.start({
      dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_BOT_BOX: "required", DMZ_SERVER_IMAGE: "1" }, log: (line) => lines.push(line),
      detect: () => ({ box: "off", reason: "userns-refused", tools: null }),
    });
    expect(detection.box).toBe("off");
    expect(box.enabled()).toBe(false);
    expect(box.refusing()).toBe(true);
    expect(() => box.wrap({ command: "claude", args: [], env: {} })).toThrow(/requires the bots' sandbox, and it could not start: this host does not let/);
    try { box.wrap({ command: "claude", args: [], env: {} }); } catch (error) { expect((error as { code?: string }).code).toBe("EBOXREQUIRED"); }
    expect(box.sandboxStatus()).toEqual({ state: "refusing", reason: "userns-refused", required: true, checks: null });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^bot box: REQUIRED but it could not start \(userns-refused\): every bot's command is refused until it can, because this host does not let the server's container make the sandbox's namespaces/);
  });

  it("the server image, not required: runs as before with the box off, and says so to the admin and in the log", async () => {
    const box = new BotBox();
    boxes.push(box);
    const lines: string[] = [];
    await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_SERVER_IMAGE: "1" }, log: (line) => lines.push(line), detect: () => ({ box: "off", reason: "userns-refused", tools: null }) });
    expect(box.refusing()).toBe(false);
    expect(box.wrap({ command: "claude", args: [], env: {} })).toBeNull();
    expect(box.sandboxStatus()).toEqual({ state: "off", reason: "userns-refused", required: false, checks: null });
    expect(lines[0]).toMatch(/^bot box: off \(userns-refused\): bots run beside the server, able to read its settings and keys\. On a server installed with deploy\/install\.sh, run the install command again/);
    const off = new BotBox();
    boxes.push(off);
    await off.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_IMAGE: "server", DMZ_BOT_BOX: "0" }, log: () => {} });
    expect(off.sandboxStatus()).toEqual({ state: "off", reason: "switched-off", required: false, checks: null });
  });

  it.skipIf(process.platform === "win32")("required and running: a self-check that fails a must-pass check, or gives no answer, refuses every spawn; a warning never does", async () => {
    const started = async (env: Record<string, string>) => {
      const box = new BotBox();
      boxes.push(box);
      const lines: string[] = [];
      await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env, log: (line) => lines.push(line),
        detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
      return { box, lines };
    };
    const warned = await started({ DMZ_BOT_BOX: "required", DMZ_SERVER_IMAGE: "1" });
    warned.box.noteChecks({ passed: 30, total: 32, failed: ["hostname-private", "nested-userns-blocked"], at: 1 }, (line) => warned.lines.push(line));
    expect(warned.box.refusing()).toBe(false);
    expect(warned.box.wrap({ command: "/usr/bin/true", args: [], env: { PATH: "/usr/bin" } })?.command).toBe("/usr/bin/bwrap");
    expect(warned.box.sandboxStatus()).toEqual({ state: "on", reason: null, required: true, checks: { passed: 30, total: 32, failed: ["hostname-private", "nested-userns-blocked"], warned: ["hostname-private", "nested-userns-blocked"] } });

    const failed = await started({ DMZ_BOT_BOX: "required", DMZ_SERVER_IMAGE: "1" });
    failed.box.noteChecks({ passed: 31, total: 33, failed: ["config-hidden", "nested-userns-blocked"], at: 1 }, (line) => failed.lines.push(line));
    expect(failed.box.refusing()).toBe(true);
    expect(() => failed.box.wrap({ command: "/usr/bin/true", args: [], env: {} })).toThrow(/requires the bots' sandbox, and its self-check failed a check that must pass/);
    try { failed.box.wrap({ command: "/usr/bin/true", args: [], env: {} }); } catch (error) { expect((error as { code?: string; reason?: string })).toMatchObject({ code: "EBOXREQUIRED", reason: "self-check-failed" }); }
    expect(failed.box.sandboxStatus()).toMatchObject({ state: "refusing", reason: "self-check-failed", required: true, checks: { failed: ["config-hidden", "nested-userns-blocked"], warned: ["nested-userns-blocked"] } });
    expect(failed.lines.at(-1)).toBe("bot box: REQUIRED and its self-check failed (config-hidden): every bot's command is refused until the server starts again with a self-check that passes.");

    const silent = await started({ DMZ_BOT_BOX: "required", DMZ_SERVER_IMAGE: "1" });
    silent.box.noteChecks({ passed: 0, total: 0, failed: [], at: 1, error: "the probe did not answer within 60000 ms" }, () => {});
    expect(silent.box.refusing()).toBe(true);

    // Not required (a server image someone runs by hand): the failure is shown, and bots run as before.
    const shown = await started({ DMZ_SERVER_IMAGE: "1" });
    shown.box.noteChecks({ passed: 31, total: 32, failed: ["config-hidden"], at: 1 }, () => {});
    expect(shown.box.refusing()).toBe(false);
    expect(shown.box.sandboxStatus()).toMatchObject({ state: "on", checks: { failed: ["config-hidden"], warned: [] } });
  });

  it("finds the boxes this server started that still run: its own bubblewrap children, whatever their command line", () => {
    const proc = temp();
    const stat = (pid: number, comm: string, ppid: number) => { mkdirSync(join(proc, String(pid))); writeFileSync(join(proc, String(pid), "stat"), `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1\n`); };
    stat(101, "bwrap", 42);
    stat(102, "bwrap", 7);
    stat(103, "node", 42);
    stat(104, "bwrap", 42);
    stat(105, "a (bwrap) b", 42);
    mkdirSync(join(proc, "self"));
    expect(runningBoxes(42, proc).sort()).toEqual([101, 104]);
    expect(runningBoxes(42, join(proc, "missing"))).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("a box found but unable to open its gates: the server image keeps running and refuses every spawn; a Cloud home's start stops, as before", async () => {
    const blocked = () => { const dataDir = temp(); writeFileSync(join(dataDir, "box"), "a file where the box's folder goes"); return dataDir; };
    const tools = { box: "bwrap" as const, reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } };
    const required = new BotBox();
    boxes.push(required);
    const lines: string[] = [];
    const detection = await required.start({ dataDir: blocked(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_BOT_BOX: "required", DMZ_SERVER_IMAGE: "1" }, log: (line) => lines.push(line), detect: () => tools });
    expect(detection).toEqual({ box: "off", reason: "start-failed", tools: null });
    expect(required.enabled()).toBe(false);
    expect(required.refusing()).toBe(true);
    expect(() => required.wrap({ command: "claude", args: [], env: {} })).toThrow(/could not start: it could not open its gates/);
    expect(required.sandboxStatus()).toEqual({ state: "refusing", reason: "start-failed", required: true, checks: null });
    expect(lines[0]).toMatch(/^bot box: could not start: /);
    expect(lines[1]).toMatch(/^bot box: REQUIRED but it could not start \(start-failed\)/);
    // The server image without `required` (a bare `docker run`): the box was found, so no bot runs without it.
    const image = new BotBox();
    boxes.push(image);
    const imageLines: string[] = [];
    await image.start({ dataDir: blocked(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_SERVER_IMAGE: "1" }, log: (line) => imageLines.push(line), detect: () => tools });
    expect(image.refusing()).toBe(true);
    expect(() => image.wrap({ command: "claude", args: [], env: {} })).toThrow(/could not start: it could not open its gates/);
    expect(image.sandboxStatus()).toEqual({ state: "refusing", reason: "start-failed", required: false, checks: null });
    expect(imageLines[1]).toMatch(/^bot box: found but it could not start \(start-failed\)/);
    // A Cloud home (Team Clouds too) and a desktop that switched the box on: the start fails, so the server never serves
    // a bot unconfined, and the gates it opened are closed again.
    for (const env of [{ DMZ_CLOUD_ROLE: "home" }, { DMZ_CLOUD_ROLE: "team" }, { DMZ_BOT_BOX: "1" }]) {
      const box = new BotBox();
      boxes.push(box);
      await expect(box.start({ dataDir: blocked(), home: temp(), port: 8799, denyEnv: new Set(), env, log: () => {}, detect: () => tools }), JSON.stringify(env)).rejects.toThrow();
      expect(box.enabled()).toBe(false);
      expect(box.broker()).toBeNull();
    }
  });

  it("shows nothing new where nobody asked for the box this way: the desktop app, a Cloud, a server from source", async () => {
    const box = new BotBox();
    boxes.push(box);
    await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: {}, log: () => {} });
    expect(box.sandboxStatus()).toBeNull();
    expect(box.refusing()).toBe(false);
    const cloud = new BotBox();
    boxes.push(cloud);
    await cloud.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_CLOUD_ROLE: "home" }, log: () => {}, detect: () => ({ box: "off", reason: "userns-refused", tools: null }) });
    expect(cloud.sandboxStatus()).toBeNull();
    expect(cloud.refusing()).toBe(false);
    expect(cloud.wrap({ command: "claude", args: [], env: {} })).toBeNull();
  });

  it.skipIf(process.platform === "win32")("required and on: wraps, and the admin sees the self-check", async () => {
    const box = new BotBox();
    boxes.push(box);
    await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_BOT_BOX: "required" }, log: () => {}, detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
    expect(box.refusing()).toBe(false);
    expect(box.hardensServerReads()).toBe(true);
    expect(box.wrap({ command: "/usr/bin/codex", args: [], env: { PATH: "/usr/bin" } })?.command).toBe("/usr/bin/bwrap");
    expect(box.sandboxStatus()).toEqual({ state: "on", reason: null, required: true, checks: null });
    box.noteChecks({ passed: 30, total: 31, failed: ["egress-public-allowed"], at: 1 }, () => {});
    expect(box.sandboxStatus()?.checks).toEqual({ passed: 30, total: 31, failed: ["egress-public-allowed"], warned: ["egress-public-allowed"] });
    expect(box.refusing()).toBe(false);
  });

  it.skipIf(process.platform === "win32")("on a Cloud home the box is on, and the server's own engine reads stay as they were", async () => {
    const cloud = new BotBox();
    boxes.push(cloud);
    await cloud.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_CLOUD_ROLE: "home" }, log: () => {}, detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
    expect(cloud.enabled()).toBe(true);
    expect(cloud.hardensServerReads()).toBe(false);
    const image = new BotBox();
    boxes.push(image);
    await image.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: { DMZ_SERVER_IMAGE: "1" }, log: () => {}, detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
    expect(image.hardensServerReads()).toBe(true);
  });

  it("off: no relay", async () => {
    const box = new BotBox();
    boxes.push(box);
    await box.start({ dataDir: temp(), home: temp(), port: 8799, denyEnv: new Set(), env: {}, log: () => {} });
    expect(await box.openRelay()).toBeNull();
  });
});

describe("the box a bot's Chrome runs in", () => {
  const boxes: BotBox[] = [];
  const dirs: string[] = [];
  afterEach(async () => {
    for (const box of boxes.splice(0)) await box.stop();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const temp = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-box-")); dirs.push(dir); return dir; };

  it("is no box off a Cloud home, which is what Windows gets", () => {
    expect(new BotBox().browserBox(9, []), "no box off a Cloud home").toBeNull();
  });

  it("is refused, not skipped, on a server mode whose box is required and could not start: that Chrome does not start", async () => {
    const box = new BotBox();
    boxes.push(box);
    const dataDir = join(temp(), ".dmzbot");
    await box.start({ dataDir, home: dirname(dataDir), port: 0, denyEnv: new Set(), log: () => {}, env: { DMZ_BOT_BOX: "required" }, detect: () => ({ box: "off", reason: "no-bwrap", tools: null }) });
    expect(() => box.browserBox(5, [])).toThrow(BoxRequiredError);
    expect(() => box.browserBox(5, [])).toThrow(/requires the bots' sandbox/);
  });

  it("is still no box where nobody required one and none started", async () => {
    const box = new BotBox();
    boxes.push(box);
    const dataDir = join(temp(), ".dmzbot");
    await box.start({ dataDir, home: dirname(dataDir), port: 0, denyEnv: new Set(), log: () => {}, env: {}, detect: () => ({ box: "off", reason: "no-bwrap", tools: null }) });
    expect(box.browserBox(5, [])).toBeNull();
  });

  // On, the box's gates listen on unix sockets, which Windows refuses at a file path; the box runs only on a Linux Cloud
  // home (detect.ts says "not-linux" anywhere else).
  it.skipIf(process.platform === "win32")("has the host's network and the read-only paths asked for, and none of HOME or the data folder", async () => {
    const box = new BotBox();
    boxes.push(box);
    const dataDir = join(temp(), "home", ".dmzbot"), home = dirname(dataDir);
    mkdirSync(dataDir, { recursive: true });
    await box.start({ dataDir, home, port: 8799, denyEnv: new Set(), env: {}, log: () => {}, detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
    const uploads = join(dataDir, "browser-uploads");
    const browser = box.browserBox(9, [uploads])!;
    expect(browser.bwrap).toBe("/usr/bin/bwrap");
    const bind = (target: string) => browser.options.some((arg, i) => arg === "--bind" && browser.options[i + 2] === target);
    expect(bind(home), "HOME is not the browser's").toBe(false);
    expect(browser.options.join(" ")).not.toContain(`--tmpfs ${dataDir}`);
    expect(browser.options.join(" "), "the engines are the turns' only").not.toContain(join(dataDir, "tools"));
    expect(browser.options).not.toContain("--unshare-net");
    expect(browser.options).toEqual(expect.arrayContaining(["--unshare-user", "--unshare-pid", "--die-with-parent"]));
    expect(browser.options.join(" ")).toContain(`${uploads} ${uploads}`);
    expect(browser.options.slice(browser.options.indexOf(uploads) - 1)[0]).toMatch(/^--ro-bind/u);
    if (browser.seccomp) expect(browser.options.join(" ")).toContain("--seccomp 9");
  });
});

describe("spawnCli goes through the box", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    const { botBox } = await import("./box.ts");
    await botBox.stop();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it.skipIf(process.platform === "win32")("a bot spawn runs under the box's command; other spawns and box: false do not", async () => {
    const { botBox } = await import("./box.ts");
    const dir = mkdtempSync(join(tmpdir(), "dmz-spawn-"));
    dirs.push(dir);
    // A stand-in for bwrap: records its argv, then runs what follows `--`.
    const fakeBwrap = join(dir, "fake-bwrap.sh"), record = join(dir, "argv.txt");
    writeFileSync(fakeBwrap, `#!/bin/sh\nprintf '%s\\n' "$@" > ${record}\nwhile [ "$1" != "--" ]; do shift; done; shift\nexec "$@"\n`);
    chmodSync(fakeBwrap, 0o755);
    await botBox.start({
      dataDir: join(dir, "data"), home: dir, port: 8799, denyEnv: new Set(), env: {}, log: () => {},
      // /usr/bin/true stands in for socat: the shell init starts it, waits once, and execs the engine.
      detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: fakeBwrap, socat: "/usr/bin/true" } }),
    });
    const run = async (owner: "bot" | "dmzbot", box?: false) => {
      rmSync(record, { force: true });
      const child = spawnCli("/bin/sh", ["-c", "echo ran"], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: "/usr/bin:/bin", HOME: dir, SECRET_THING: "x" }, box }, owner);
      let out = "";
      child.stdout.on("data", (chunk) => { out += chunk; });
      await waitForExit(child, 10_000);
      return { out: out.trim(), boxed: existsSync(record), argv: existsSync(record) ? readFileSync(record, "utf8") : "" };
    };
    const boxed = await run("bot");
    expect(boxed.boxed).toBe(true);
    expect(boxed.out).toBe("ran");
    expect(boxed.argv).toContain("--unshare-net");
    expect(boxed.argv).toContain("/run/dmz/egress.sock");
    const engines = npmEnginesPrefix(join(dir, "data"));
    expect(boxed.argv, "the engines DmzBot installed, read-only").toContain(`--ro-bind-try\n${engines}\n${engines}\n`);
    expect((await run("dmzbot")).boxed).toBe(false);
    expect((await run("bot", false)).boxed).toBe(false);
    expect(botBox.report().boxed).toBe(1);
  });

  it.skipIf(process.platform === "win32")("where the box is required and did not start, a bot spawn throws before anything runs; other spawns still run", async () => {
    const { botBox } = await import("./box.ts");
    const dir = mkdtempSync(join(tmpdir(), "dmz-spawn-"));
    dirs.push(dir);
    const marker = join(dir, "ran.txt");
    await botBox.stop();
    await botBox.start({ dataDir: join(dir, "data"), home: dir, port: 8799, denyEnv: new Set(), env: { DMZ_BOT_BOX: "required" }, log: () => {}, detect: () => ({ box: "off", reason: "no-bwrap", tools: null }) });
    const spawnIt = (owner: "bot" | "dmzbot", box?: false) => spawnCli("/bin/sh", ["-c", `echo ran > ${marker}`], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: "/usr/bin:/bin", HOME: dir }, box }, owner);
    expect(() => spawnIt("bot")).toThrow(/bubblewrap is not installed in this server's image\. The bot's command was not run\./);
    expect(existsSync(marker)).toBe(false);
    // A configured server asked into the box is refused too; a spawn of the server's own (a login, a probe) is not.
    expect(() => spawnCli("/bin/sh", ["-c", `echo ran > ${marker}`], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: "/usr/bin:/bin" }, box: { configured: true } }, "dmzbot")).toThrow(/requires the bots' sandbox/);
    expect(existsSync(marker)).toBe(false);
    await waitForExit(spawnIt("dmzbot"), 10_000);
    expect(readFileSync(marker, "utf8").trim()).toBe("ran");
    rmSync(marker);
    await waitForExit(spawnIt("bot", false), 10_000);
    expect(existsSync(marker)).toBe(true);
    await botBox.stop();
  });
});

describe("BoxRunner: a conversation's memory layer", () => {
  // A plan over the Linux box's POSIX paths, which Windows' path module would join with backslashes.
  it.skipIf(process.platform === "win32")("puts it back in that conversation's boxes only, written or read-only as the audience rule says at each start", () => {
    const dataDir = "/data/.dmzbot";
    const setup = { dataDir, home: "/data", codeRoots: ["/app"], engineRoots: [], bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: `${dataDir}/box/egress.sock` }, { name: "harness", port: 8799, socket: `${dataDir}/box/harness.sock` }] };
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set() });
    const layer = join(dataDir, "workspaces", "bot-a--member-p_ada");
    const request = { command: "/usr/bin/x", args: [], cwd: join(dataDir, "task-workspaces", "bot-a", "thread-1"), env: { PATH: "/usr/bin", HOME: "/data" } };
    let write = true;
    const other = { ...request, cwd: join(dataDir, "task-workspaces", "bot-a", "thread-2") };
    runner.scopeAudiences(({ threadId }) => ({ teamReadOnly: true, ...(threadId === "thread-1" ? { memory: { source: layer, write } } : {}) }));
    expect(runner.wrap(request).plan.writable).toContain(layer);
    // Another conversation of the same bot never gets it.
    expect(JSON.stringify(runner.wrap(other).args)).not.toContain(layer);
    write = false;
    const readOnly = runner.wrap(request);
    expect(readOnly.plan.writable).not.toContain(layer);
    expect(JSON.stringify(readOnly.args), "still there to read").toContain(layer);
  });
});

describe("BotBox: a conversation's memory folder in the audience key", () => {
  const roots: string[] = [];
  /** A data folder in a home of its own, neither made by the server yet. */
  const temp = () => { const root = mkdtempSync(join(tmpdir(), "dmz-box-memory-")); roots.push(root); return join(root, "home", ".dmzbot"); };
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

  it.skipIf(process.platform === "win32")("changes with the folder and with whether it may be written, and with nothing else", async () => {
    const box = new BotBox(), dataDir = temp();
    mkdirSync(dataDir, { recursive: true });
    await box.start({ dataDir, home: dirname(dataDir), port: 0, denyEnv: new Set(), log: () => {}, env: { DMZ_BOT_BOX: "1" }, detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
    try {
      const cwd = join(dataDir, "task-workspaces", "bot-a", "thread-1"), source = join(dataDir, "workspaces", "bot-a--room-g1");
      const keys = (memory?: { source: string; write: boolean }) => {
        box.scopeAudiences(({ threadId, sharedProcess }) => ({ teamReadOnly: true, ...(memory ? { memory } : {}), ...(sharedProcess ? { threads: { rw: [threadId], ro: [] } } : {}) }));
        return [box.audienceKey({ cwd }), box.sharedThreadsKey({ cwd })];
      };
      const read = keys({ source, write: false });
      expect(read.every((key) => typeof key === "string")).toBe(true);
      expect(keys({ source, write: false }), "the same turn again").toEqual(read);
      box.scopeAudiences(() => ({ teamReadOnly: true, memoryOff: true }));
      const off = box.audienceKey({ cwd });
      expect([read[0], keys()[0]], "a bot's memory turned off").not.toContain(off);
      expect(keys({ source, write: false }), "and on again").toEqual(read);
      for (const other of [keys({ source, write: true }), keys({ source: `${source}2`, write: false }), keys()]) {
        expect(other[0]).not.toBe(read[0]);
        expect(other[1]).not.toBe(read[1]);
      }
    } finally { box.scopeAudiences(null); await box.stop(); }
  });

  it.skipIf(process.platform === "win32")("makes the folder before the box starts, so an engine started ahead of the first turn has it", () => {
    const dataDir = temp(), source = join(dataDir, "workspaces", "bot-a--member-p_ada");
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup: { dataDir, home: dirname(dataDir), codeRoots: [], engineRoots: [], bridges: [] }, denyEnv: new Set() });
    runner.scopeAudiences(() => ({ teamReadOnly: true, memory: { source, write: true } }));
    expect(existsSync(source)).toBe(false);
    const wrapped = runner.wrap({ command: "/usr/bin/x", args: [], cwd: join(dataDir, "task-workspaces", "bot-a", "thread-1"), env: { PATH: "/usr/bin", HOME: dirname(dataDir) } });
    expect(existsSync(source)).toBe(true);
    expect(wrapped.plan.writable).toContain(source);
  });
});

describe("the probe tells the server and the canary from a box process with the same pid", () => {
  // /proc/<pid>/stat as Linux 6.8 writes it; the command may hold spaces and parentheses.
  const stat = (start: string) => `331 (node (MainThread)) S 1 331 331 0 -1 4194560 26085 0 0 0 63 12 0 0 20 0 11 0 ${start} 1270784000 23468 18446744073709551615`;

  it("reads a process's start after its command, however that is spelled", () => {
    expect(processStart(331, () => stat("4321789"))).toBe("4321789");
    expect(processStart(331, () => { throw new Error("ENOENT"); })).toBeNull();
    if (process.platform === "linux") expect(processStart("self")).toMatch(/^\d+$/);
  });

  it("counts a pid as the same process only when it started at the same moment", () => {
    expect(seesProcess(7, "4321789", () => "4321789")).toBe(true);
    expect(seesProcess(7, "4321789", () => "88")).toBe(false);
    expect(seesProcess(7, "4321789", () => null)).toBe(false);
  });
});

describe("the self-check's kernel-keyring call", () => {
  const missing = { error: Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }), status: null };
  it("is made with python3 where there is one (a Cloud), else with perl (the server image has no python3)", () => {
    const asked: string[] = [];
    expect(keyringDenied((command) => { asked.push(command); return { stdout: "errno 1\n", status: 0 }; })).toEqual([true, "python3: errno 1"]);
    expect(asked).toEqual(["python3"]);
    asked.length = 0;
    expect(keyringDenied((command) => { asked.push(command); return command === "python3" ? missing : { stdout: "errno 1", status: 0 }; })).toEqual([true, "perl: errno 1"]);
    expect(asked).toEqual(["python3", "perl"]);
    expect(KEYRING_PROBES.map((probe) => probe.command)).toEqual(["python3", "perl"]);
  });

  it("fails when the call went through, or when nothing here could make it", () => {
    expect(keyringDenied(() => ({ stdout: "ok", status: 0 }))).toEqual([false, "python3: ok"]);
    expect(keyringDenied(() => missing)).toEqual([false, "could not be checked: neither python3 nor perl is here"]);
  });

  // The perl line itself, run here: an unfiltered process may add a key (ok), or the kernel says why not; never a perl error.
  it.skipIf(process.platform !== "linux")("the perl line runs as written", () => {
    const [, detail] = keyringDenied((command, args) => command === "perl" ? spawnSync(command, args, { encoding: "utf8" }) : missing);
    expect(detail).toMatch(/^perl: (ok|errno \d+)$/);
  });
});

describe("the box's gates in server mode", () => {
  const network = { identify: () => null, agentNetwork: () => null };

  it("turns the fixed blocks on in the egress gate and the broker, takes the network connectors out of the egress gate, and puts the agents' network in", () => {
    expect(boxGateOptions(network)).toEqual({ egress: { fixedBlocks: true, identify: network.identify, agentNetwork: network.agentNetwork }, broker: { fixedBlocks: true } });
  });
});

describe("BoxRunner.wrap: the process's token in the proxy address", () => {
  const setup = { dataDir: "/data/.dmzbot", home: "/data", codeRoots: ["/app"], engineRoots: [], bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: "/data/.dmzbot/box/egress.sock" }, { name: "broker", port: 8798, socket: "/data/.dmzbot/box/broker.sock" }] };
  function broker() {
    const live = new Map<string, { botId: string | null; threadId: string | null; grants: string[] }>();
    let n = 0;
    return {
      live,
      port: 8798,
      mintForProcess: (input: { botId?: string | null; threadId?: string | null; grants: Record<string, unknown> }) => {
        const token = `dmz_t0_${(++n).toString(16).padStart(48, "0")}`;
        live.set(token, { botId: input.botId ?? null, threadId: input.threadId ?? null, grants: Object.keys(input.grants) });
        return { token };
      },
      revoke: (token: string) => { live.delete(token); },
    };
  }
  const PROXY_NAMES = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"];

  it("server mode: every proxy variable carries dmz:<the process's token>, the token says its bot and conversation, and it ends with the process", () => {
    const minted = broker();
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(), broker: minted, serverMode: true });
    const wrapped = runner.wrap({ command: "/usr/bin/sh", args: ["-c", "curl https://api.exemplo.com"], cwd: "/data/.dmzbot/task-workspaces/b1/t1", env: { PATH: "/usr/bin", HOME: "/data" } });
    const token = /^http:\/\/dmz:(dmz_t0_[0-9a-f]{48})@127\.0\.0\.1:(\d+)$/.exec(wrapped.env.HTTP_PROXY ?? "");
    expect(token, wrapped.env.HTTP_PROXY).not.toBeNull();
    expect(Number(token![2])).toBe(BOX_EGRESS_PORT);
    for (const name of PROXY_NAMES) expect(wrapped.env[name]).toBe(wrapped.env.HTTP_PROXY);
    expect(wrapped.token).toBe(token![1]);
    expect(minted.live.get(token![1])).toEqual({ botId: "b1", threadId: "t1", grants: [] });
    // git sends the proxy credential only after a 407, which the gate never answers, unless told to send it at once.
    expect(wrapped.env.GIT_HTTP_PROXY_AUTHMETHOD).toBe("basic");
    wrapped.release();
    expect(minted.live.has(token![1])).toBe(false);
  });

  it("server mode: a process with keys uses the same token for its keys and for the proxy", () => {
    const minted = broker();
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(), broker: minted, serverMode: true });
    const wrapped = runner.wrap({ command: "/usr/local/bin/claude", args: [], cwd: "/data/.dmzbot/task-workspaces/b1/t1", engine: "claudeAgent", env: { PATH: "/usr/bin", HOME: "/data", ANTHROPIC_API_KEY: "sk-ant-fixture" }, allowEnv: ["ANTHROPIC_API_KEY"] });
    expect(wrapped.env.ANTHROPIC_API_KEY).toMatch(/^dmz_t0_/);
    expect(wrapped.env.HTTP_PROXY).toBe(`http://dmz:${wrapped.env.ANTHROPIC_API_KEY}@127.0.0.1:${BOX_EGRESS_PORT}`);
  });

  it.skipIf(process.platform === "win32")("server mode: an engine's box can be reached for its conversation's preview, and no longer once it ends", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-preview-box-"));
    const dataDir = join(dir, "data");
    mkdirSync(join(dataDir, "box"), { recursive: true });
    try {
      const options = { bwrap: "/usr/bin/bwrap", bridge, setup: { ...setup, dataDir }, denyEnv: new Set<string>() };
      const runner = new BoxRunner({ ...options, broker: broker(), serverMode: true });
      const spawn = { command: "/usr/bin/sh", args: ["-c", "true"], cwd: join(dataDir, "task-workspaces", "b9", "p1"), env: { PATH: "/usr/bin", HOME: "/data" } };
      const engine = runner.wrap({ ...spawn, engine: "claudeAgent" });
      expect(previewBoxes.has("b9", "p1", null)).toBe(true);
      expect(engine.args).toContain("--relay=/run/dmz/relay.sock");
      // Neither a server a bot configured, nor another conversation, nor a runner outside server mode.
      const other = runner.wrap({ ...spawn, cwd: join(dataDir, "task-workspaces", "b9", "p2") });
      const local = new BoxRunner({ ...options, broker: broker() }).wrap({ ...spawn, cwd: join(dataDir, "task-workspaces", "b9", "p3"), engine: "claudeAgent" });
      for (const wrapped of [other, local]) expect(wrapped.args.join(" ")).not.toContain("--relay");
      expect(previewBoxes.has("b9", "p2", null)).toBe(false);
      expect(previewBoxes.has("b9", "p3", null)).toBe(false);
      engine.release();
      expect(previewBoxes.has("b9", "p1", null)).toBe(false);
      other.release(); local.release();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("outside server mode (the box's own checks): the proxy address carries no credential", () => {
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(), broker: broker() });
    const wrapped = runner.wrap({ command: "/usr/bin/sh", args: ["-c", "true"], cwd: "/data/.dmzbot/task-workspaces/b1/t1", env: { PATH: "/usr/bin", HOME: "/data" } });
    for (const name of PROXY_NAMES) expect(wrapped.env[name]).toBe(`http://127.0.0.1:${BOX_EGRESS_PORT}`);
    expect(wrapped.token).toBeNull();
    expect(runner.wrap({ command: "/usr/bin/sh", args: [], env: { PATH: "/usr/bin" } }).env.GIT_HTTP_PROXY_AUTHMETHOD).toBeUndefined();
  });
});

describe("BoxRunner.wrap: a declared provider", () => {
  const setup = { dataDir: "/data/.dmzbot", home: "/data", codeRoots: [], engineRoots: [], bridges: [{ name: "broker", port: 18080, socket: "/data/.dmzbot/box/broker.sock" }] };
  const current = async () => "the-real-secret";

  it.each([true, false])("gives the process the token and the broker's address, and the grant without the secret (server mode %s)", (serverMode) => {
    const granted: Array<Record<string, unknown>> = [];
    let minted = 0;
    const broker = { port: 18080, mintForProcess: (input: { grants: Record<string, unknown> }) => { granted.push(input.grants); return { token: `dmz_t0_${String(++minted % 10).repeat(48)}` }; }, revoke: () => {} };
    const runner = new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(), broker, serverMode });
    const wrapped = runner.wrap({
      command: "/usr/bin/qwen", args: [], env: { PATH: "/usr/bin" },
      declared: [{ name: "declared", keyEnv: "QWEN_KEY", header: "authorization", baseUrlEnv: "QWEN_URL", baseUrl: "https://model.example/v1", current }],
    });
    expect(wrapped.env.QWEN_KEY).toBe(wrapped.token);
    expect(wrapped.env.QWEN_URL).toBe(`http://127.0.0.1:18080/b/${wrapped.token}/declared`);
    expect(granted.at(-1)).toEqual({ declared: { upstream: "https://model.example/v1", headers: {}, header: "authorization", current: expect.any(Function) } });
    expect(JSON.stringify([wrapped.args, wrapped.env])).not.toContain("the-real-secret");
  });
});

describe("BotBox: the broker knows the server's own port", () => {
  it.skipIf(process.platform === "win32")("never opens it, though an address declared internal names it", async () => {
    const box = new BotBox();
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-box-")), home = mkdtempSync(join(tmpdir(), "dmz-home-"));
    try {
      await box.start({ dataDir, home, port: 8799, denyEnv: new Set(), env: {}, log: () => {}, detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: null } }) });
      for (const port of [8799, 18080]) {
        const minted = box.broker()!.mintForThread({ threadId: "t1", grants: { declared: { upstream: `http://127.0.0.1:${port}/v1`, headers: {}, header: "x-api-key", current: async () => "k", internal: { host: "127.0.0.1", port } } } });
        const status = await new Promise<number>((done, fail) => {
          const req = httpRequest({ socketPath: box.brokerSocket()!, path: `/b/${minted.token}/declared` }, (res) => { res.resume(); done(res.statusCode ?? 0); });
          req.on("error", fail);
          req.end();
        });
        expect(status).toBe(403);
      }
    } finally {
      await box.stop();
      rmSync(dataDir, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });
});
