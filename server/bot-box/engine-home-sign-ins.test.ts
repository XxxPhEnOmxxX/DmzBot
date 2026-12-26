// A box in an audience's engine home gets what its engine uses, not every engine's sign-in (2026-12-24-30). Fake HOME and
// data folder, fake values; the box is only planned, never run.
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { EngineHomes } from "../engine-homes/engine-homes.ts";
import { BOX_BROKER_PORT, BoxRunner } from "./box.ts";
import { bwrapArgs, visibleInBox, type BoxPlan } from "./plan.ts";

// Under the checkout: a box keeps /tmp its own, so a fixture HOME there is never the box's.
const checkoutUnderTmp = ["/tmp", "/var/tmp", realpathSync(tmpdir())].some((base) => realpathSync(process.cwd()).startsWith(`${base}/`));
const root = realpathSync(mkdtempSync(join(process.cwd(), ".dmz-test-engine-home-sign-ins-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const canBox = process.platform === "linux" && spawnSync("bwrap", ["--unshare-user", "--ro-bind", "/", "/", "true"]).status === 0;

const put = (path: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "{\"value\":\"fake\"}"); };

/** A server-mode spawn of `engine` with a brokered key, as procs.ts boxes it in the team's engine home. */
function spawnInHome(name: string, engine: string, env: Record<string, string>, logins: readonly string[]) {
  const serverHome = join(root, name), dataDir = join(serverHome, ".dmzbot");
  for (const login of logins) put(join(serverHome, login));
  const cwd = join(dataDir, "task-workspaces", "bot-a", "thread-1");
  for (const folder of [cwd, join(dataDir, "box"), join(dataDir, "workspaces", "bot-a")]) mkdirSync(folder, { recursive: true });
  const homes = new EngineHomes();
  homes.start({ dataDir, serverHome, audienceOf: () => "team", threads: () => [], env: {}, log: () => {}, commonSignIns: true });
  const runner = new BoxRunner({
    bwrap: "/usr/bin/bwrap", bridge: { socat: null, bridgeScript: "/app/box-bridge.js", node: "/usr/local/bin/node" },
    setup: { dataDir, home: serverHome, codeRoots: [], engineRoots: [], bridges: [] },
    denyEnv: new Set(), serverMode: true,
    broker: { port: BOX_BROKER_PORT, mintForProcess: () => ({ token: `dmz_t0_${randomBytes(24).toString("hex")}` }), revoke: () => {} },
  });
  const wrap = (kind = engine) => homes.within("thread-1", () => {
    const homed = homes.forSpawn({ PATH: "/usr/bin", HOME: serverHome, ...env })!;
    const wrapped = runner.wrap({ command: "engine", args: [], cwd, env: homed.env, ...(kind ? { engine: kind } : {}), home: homed.home, shared: homed.shared, signInFolders: homed.signInFolders });
    return { wrapped, home: homed.home };
  });
  /** What the server did in the home before: the sync of its own sign-ins, on a spawn with no folder of its own. */
  const syncedBefore = () => homes.within("thread-1", () => homes.forSpawn({ PATH: "/usr/bin", HOME: serverHome })!.home);
  return { serverHome, dataDir, wrap, syncedBefore };
}

/** The sign-ins the box shows, at the server's own place or at the engine home's copy. */
function shownLogins(plan: BoxPlan, serverHome: string, engineHome: string, logins: readonly string[]): string[] {
  const visible = (path: string) => visibleInBox(plan, path) !== "none"
    || plan.mounts.some((mount) => (mount.kind === "bind" || mount.kind === "ro") && mount.source === path && visibleInBox(plan, mount.target) !== "none");
  return logins.flatMap((login) => [join(serverHome, login), join(engineHome, login)])
    .filter((path) => existsSync(path) && visible(path)).map((path) => relative(root, path));
}

const CLAUDE_LOGIN = ".claude/.credentials.json";
const OTHERS = [".codex/auth.json", ".codex/config.toml", ".gemini/settings.json"];

describe.skipIf(checkoutUnderTmp)("another engine's sign-in in the server's HOME, in server mode's engine home", () => {
  it.each(OTHERS)("a Claude bot by API key starts with %s there, and its box shows none of it", (login) => {
    const spawn = spawnInHome(`claude-${login.replaceAll("/", "-")}`, "claudeAgent", { ANTHROPIC_API_KEY: "fake-key" }, [login]);
    const { wrapped, home } = spawn.wrap();
    expect(wrapped.env.ANTHROPIC_API_KEY).toMatch(/^dmz_t0_/);
    expect(shownLogins(wrapped.plan, spawn.serverHome, home, [login])).toEqual([]);
  });

  it("a Codex bot by API key starts with a Claude login there", () => {
    const spawn = spawnInHome("codex", "codex", { OPENAI_API_KEY: "fake-key" }, [CLAUDE_LOGIN]);
    const { wrapped, home } = spawn.wrap();
    expect(shownLogins(wrapped.plan, spawn.serverHome, home, [CLAUDE_LOGIN])).toEqual([]);
  });

  it("two engines of one audience keep working in the same home: the covering is the box's, never the disk's", () => {
    const codexLogin = ".codex/auth.json";
    const spawn = spawnInHome("two-engines", "claudeAgent", { ANTHROPIC_API_KEY: "fake-key" }, [codexLogin]);
    const first = spawn.wrap();
    const copy = join(first.home, codexLogin);
    expect(readFileSync(copy, "utf8")).toBe(readFileSync(join(spawn.serverHome, codexLogin), "utf8"));
    // The engine's own folders stay, and Codex's own box would still get its sign-in (and be refused for it).
    const transcripts = join(first.home, ".claude", "projects", "a.jsonl");
    put(transcripts);
    expect(visibleInBox(spawn.wrap().wrapped.plan, transcripts)).toBe("rw");
    expect(() => spawn.wrap("codex")).toThrow(/sign-in file/);
    expect(existsSync(copy)).toBe(true);
  });

  it("a process of no engine sees no engine's sign-in", () => {
    const logins = [CLAUDE_LOGIN, ...OTHERS];
    const spawn = spawnInHome("no-engine", "", {}, logins);
    const { wrapped, home } = spawn.wrap();
    expect(shownLogins(wrapped.plan, spawn.serverHome, home, logins)).toEqual([]);
  });

  it.skipIf(!canBox)("in a real box another engine's copy cannot be read, moved, or brought back by a later copy", () => {
    const spawn = spawnInHome("real-box", "claudeAgent", { ANTHROPIC_API_KEY: "fake-key" }, [".codex/auth.json", ".config/muse/auth.json"]);
    const { wrapped, home } = spawn.wrap();
    const script = `cat '${home}/.codex/auth.json' '${home}/.config/muse/auth.json' 2>/dev/null; mv '${home}/.codex' '${home}/moved' 2>/dev/null; mv '${home}/.config' '${home}/moved-config' 2>/dev/null; echo done`;
    // The server's gate and preview sockets are not running here.
    const args = bwrapArgs({ ...wrapped.plan, mounts: wrapped.plan.mounts.filter((mount) => !("source" in mount && mount.source.endsWith(".sock"))) });
    const ran = spawnSync("bwrap", [...args, "--", "/bin/sh", "-c", script], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" } });
    expect({ stderr: ran.stderr, stdout: ran.stdout.trim() }).toEqual({ stderr: "", stdout: "done" });
    expect(existsSync(join(home, ".codex", "auth.json"))).toBe(true);
    expect(existsSync(join(home, ".config", "muse", "auth.json"))).toBe(true);
  });

  // What must not change: the engine's own sign-in would reach its process.
  it("a Claude bot with Claude's own login there is still refused", () => {
    expect(() => spawnInHome("claude-own", "claudeAgent", { ANTHROPIC_API_KEY: "fake-key" }, [CLAUDE_LOGIN]).wrap()).toThrow(/sign-in file/);
  });
});

// An account that moves to a folder of its own (a saved Claude token, a ChatGPT plan) leaves in each engine home the copy
// the server synced there while the sign-in was the file in its HOME (2026-12-14-27).
const MOVED = [
  { engine: "claudeAgent", variable: "CLAUDE_CONFIG_DIR", key: "ANTHROPIC_API_KEY", login: CLAUDE_LOGIN, file: ".credentials.json" },
  { engine: "codex", variable: "CODEX_HOME", key: "OPENAI_API_KEY", login: ".codex/auth.json", file: "auth.json" },
] as const;

describe.skipIf(checkoutUnderTmp).each(MOVED)("a $engine account that moved to a folder of its own", ({ engine, variable, key, login, file }) => {
  const account = (name: string) => join(root, name, ".dmzbot", "engine-accounts", "one");
  const start = (name: string, logins: readonly string[]) => spawnInHome(name, engine, { [key]: "fake-key", [variable]: account(name) }, logins);

  it("starts in a conversation that held the old copy, which its box does not show", () => {
    const spawn = start(`moved-${engine}`, [login]);
    const copy = join(spawn.syncedBefore(), login);
    expect(existsSync(copy)).toBe(true);
    renameSync(join(spawn.serverHome, login), join(spawn.serverHome, `${login}.off`));
    const { wrapped, home } = spawn.wrap();
    expect(shownLogins(wrapped.plan, spawn.serverHome, home, [login])).toEqual([]);
    // Covered in the box only.
    expect(existsSync(copy)).toBe(true);
  });

  it("is still refused for a sign-in file in the folder it runs on", () => {
    const name = `moved-own-${engine}`;
    const spawn = start(name, []);
    put(join(account(name), file));
    expect(() => spawn.wrap()).toThrow(/sign-in file/);
  });
});
