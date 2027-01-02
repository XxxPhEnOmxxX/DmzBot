// The Codex folder in a real box, where one can run: Linux with an unprivileged bubblewrap (a Cloud home, CI's Linux
// runner). The box is built by BoxRunner.wrap, as the server builds every bot process's. Elsewhere the suite skips.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { audienceHome, homedSpawn } from "../engine-homes/layout.ts";
import { BoxRunner } from "./box.ts";
import { detectBox } from "./detect.ts";
import type { BoxRequest } from "./plan.ts";

const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });
const available = detection.box === "bwrap" && detection.tools !== null;
const roots: string[] = [];
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
// Server mode: a bot's box never shows an engine's sign-in file (brokered-spawn.ts), so a turn has none to keep.

/** A throwaway server: its HOME, its data folder in it, and one conversation's folder. */
function server() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "dmz-codex-folder-")));
  roots.push(root);
  const home = join(root, "home"), dataDir = join(home, ".dmzbot"), outside = join(root, "outside");
  const cwd = join(dataDir, "task-workspaces", "bot-a", "t-1");
  for (const folder of [cwd, join(dataDir, "workspaces", "bot-a"), outside]) mkdirSync(folder, { recursive: true });
  const runner = new BoxRunner({
    bwrap: detection.tools?.bwrap ?? "bwrap", bridge: { socat: null, bridgeScript: "", node: process.execPath },
    setup: { dataDir, home, codeRoots: [], engineRoots: [], bridges: [] }, denyEnv: new Set(), serverMode: true,
  });
  const run = (script: string, request: Partial<BoxRequest> = {}): string => {
    const env = { HOME: home, PATH: "/usr/bin:/bin", ...request.env };
    const wrapped = runner.wrap({ command: "/bin/sh", args: ["-c", script], cwd, engine: "codex", net: "shared", ...request, env });
    const ran = spawnSync(wrapped.command, wrapped.args, { env: wrapped.env, encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe", ...wrapped.extraFds] });
    wrapped.release();
    if (ran.error || ran.signal || ran.status !== 0) throw new Error(`the box did not run: ${ran.error?.message ?? ran.signal ?? ran.status}: ${ran.stderr}`);
    return ran.stdout;
  };
  return { home, dataDir, outside, cwd, run };
}

/** Every way a shell has to put something else at `folder`'s name. Prints a line for each that worked. */
const takeOver = (folder: string) => [
  `mv "${folder}" "${folder}.moved" 2>/dev/null && echo RENAMED && mv "${folder}.moved" "${folder}"`,
  `rmdir "${folder}" 2>/dev/null && echo REMOVED && mkdir "${folder}"`,
  `mkdir -p "$HOME/empty" && mv -T "$HOME/empty" "${folder}" 2>/dev/null && echo REPLACED`,
  `ln -sfn /tmp "${folder}" 2>/dev/null; [ -L "${folder}" ] && echo LINKED`,
  `unshare -Urm sh -c 'umount -l "${folder}" 2>/dev/null; mv "${folder}" "${folder}.ns" 2>/dev/null' && echo NAMESPACE-RENAMED`,
  "echo DONE",
].join("\n");
const untouched = "DONE\n";
const isFolder = (path: string) => lstatSync(path).isDirectory();

describe.skipIf(!available)(`the Codex folder in a real box (${available ? "bubblewrap works here" : `skipped: ${detection.reason}`})`, () => {
  describe("the server's HOME", () => {
    it("stays a folder when it holds no sign-in file", () => {
      const { home, run } = server();
      put(join(home, ".codex", "history.jsonl"), "kept");
      expect(run(takeOver(join(home, ".codex")))).toBe(untouched);
      expect(isFolder(join(home, ".codex"))).toBe(true);
    }, 60_000);

    it("cannot be put there by a bot before it exists", () => {
      const { home, run } = server();
      expect(run(takeOver(join(home, ".codex")), { engine: "claudeAgent" })).toBe(untouched);
      expect(isFolder(join(home, ".codex"))).toBe(true);
    }, 60_000);

    it("still takes the turn's sessions, cache and history", () => {
      const { home, run } = server();
      const codex = join(home, ".codex");
      expect(run([
        `mkdir -p "${codex}/sessions/2027" "${codex}/cache" && echo turn > "${codex}/sessions/2027/rollout.jsonl"`,
        `echo x > "${codex}/cache/.next" && mv "${codex}/cache/.next" "${codex}/cache/models.json"`,
        `echo line >> "${codex}/history.jsonl" && rm -r "${codex}/cache" && echo DONE`,
      ].join("\n"))).toBe(untouched);
      expect(readFileSync(join(codex, "sessions", "2027", "rollout.jsonl"), "utf8")).toBe("turn\n");
      expect(readFileSync(join(codex, "history.jsonl"), "utf8")).toBe("line\n");
    }, 60_000);

    it("keeps a CODEX_HOME the server names, and every folder above it", () => {
      const { home, run } = server();
      const codex = join(home, "tools", "codex");
      mkdirSync(codex, { recursive: true });
      const request = { env: { CODEX_HOME: codex } };
      expect(run(takeOver(codex), request)).toBe(untouched);
      expect(run(takeOver(join(home, "tools")), request)).toBe(untouched);
      expect(isFolder(codex)).toBe(true);
    }, 60_000);
  });

  describe("a Team Cloud audience's home", () => {
    const audience = (dataDir: string, serverHome: string, env: Record<string, string> = {}) => {
      const homed = homedSpawn({ HOME: serverHome, PATH: "/usr/bin:/bin", ...env }, { dataDir, serverHome, home: audienceHome(dataDir, "member:p_olive") });
      for (const folder of [homed.home, ...homed.folders]) mkdirSync(folder, { recursive: true });
      return homed;
    };

    it("keeps its .codex through a Codex turn, which still writes there", () => {
      const { home, dataDir, run } = server();
      const homed = audience(dataDir, home);
      const codex = join(homed.home, ".codex");
      expect(run([`mkdir -p "${codex}/sessions" && echo turn > "${codex}/sessions/rollout.jsonl"`, takeOver(codex)].join("\n"),
        { env: homed.env, home: homed.home })).toBe(untouched);
      expect(readFileSync(join(codex, "sessions", "rollout.jsonl"), "utf8")).toBe("turn\n");
    }, 60_000);

    it("keeps its .codex through another engine's turn, before Codex ever ran there", () => {
      const { home, dataDir, run } = server();
      const homed = audience(dataDir, home);
      expect(run(takeOver(join(homed.home, ".codex")), { env: homed.env, home: homed.home, engine: "claudeAgent" })).toBe(untouched);
      expect(isFolder(join(homed.home, ".codex"))).toBe(true);
    }, 60_000);

    it("keeps the Codex home of a folder outside HOME (.dmz-folders) through every engine's turn", () => {
      const { home, dataDir, run } = server();
      const own = join(dataDir, "engine-accounts", "fake", "codex");
      const homed = audience(dataDir, home, { CODEX_HOME: own });
      const codex = homed.env.CODEX_HOME!, parent = dirname(codex);
      const mine = { env: homed.env, home: homed.home };
      expect(run([`echo turn > "${codex}/rollout.jsonl"`, takeOver(codex), takeOver(parent)].join("\n"), mine)).toBe(untouched + untouched);
      expect(readFileSync(join(codex, "rollout.jsonl"), "utf8")).toBe("turn\n");
      // A turn that does not name it, as one already running when the server first makes it.
      const other = { env: { HOME: homed.home }, home: homed.home, engine: "claudeAgent" };
      expect(run([takeOver(codex), takeOver(parent)].join("\n"), other)).toBe(untouched + untouched);
      expect(isFolder(codex)).toBe(true);
    }, 60_000);

    // The box names its folders from outside, where a link would lead out of this home.
    it.each(["the Codex home", ".dmz-folders"])("never opens the folder behind a link a turn left at the name of %s", (which) => {
      const { home, dataDir, outside, run } = server();
      const homed = audience(dataDir, home, { CODEX_HOME: join(dataDir, "engine-accounts", "fake", "codex") });
      const codex = homed.env.CODEX_HOME!, named = which === ".dmz-folders" ? dirname(codex) : codex;
      const behind = which === ".dmz-folders" ? join(outside, basename(codex)) : outside;
      put(join(behind, "history.jsonl"), "outside");
      rmSync(named, { recursive: true });
      symlinkSync(outside, named);
      expect(run(`cat "${codex}/history.jsonl" 2>/dev/null || echo UNSEEN; (echo planted > "${codex}/planted") 2>/dev/null; true`, { env: homed.env, home: homed.home })).toBe("UNSEEN\n");
      expect(existsSync(join(behind, "planted"))).toBe(false);
    }, 60_000);

    it("never opens the data folder behind a link a turn left there", () => {
      const { home, dataDir, run } = server();
      const homed = audience(dataDir, home, { CODEX_HOME: join(dataDir, "engine-accounts", "fake", "codex") });
      const codex = homed.env.CODEX_HOME!;
      put(join(dataDir, "messages.db"), "every conversation");
      rmSync(codex, { recursive: true });
      symlinkSync(relative(dirname(codex), dataDir), codex);
      expect(run(`cat "${codex}/messages.db" "${dataDir}/messages.db" 2>/dev/null || echo UNSEEN`, { env: homed.env, home: homed.home })).toBe("UNSEEN\n");
    }, 60_000);
  });

  // A link cannot be a mount point: what these pin is what the box does today with a folder that is one already.
  describe("a Codex folder that is already a link", () => {
    it("into HOME: the turn works through it and cannot move the folder behind it, but can re-point the link", () => {
      const { home, run } = server();
      const codex = join(home, ".codex"), real = join(home, "dotfiles", "codex");
      mkdirSync(real, { recursive: true });
      symlinkSync(real, codex);
      expect(run([`echo turn > "${codex}/rollout.jsonl"`, takeOver(real), takeOver(join(home, "dotfiles"))].join("\n"))).toBe(untouched + untouched);
      expect(readFileSync(join(real, "rollout.jsonl"), "utf8")).toBe("turn\n");
      run(`ln -sfn /tmp "${codex}"`);
      expect(readlinkSync(codex)).toBe("/tmp");
    }, 60_000);

    it("out of HOME: the turn does not see the folder behind it, but can re-point the link", () => {
      const { home, outside, run } = server();
      const codex = join(home, ".codex");
      put(join(outside, "history.jsonl"), "outside");
      symlinkSync(outside, codex);
      const other = { engine: "claudeAgent" };
      expect(run(`cat "${codex}/history.jsonl" 2>/dev/null || echo UNSEEN`, other)).toBe("UNSEEN\n");
      run(`ln -sfn /tmp "${codex}"`, other);
      expect(readlinkSync(codex)).toBe("/tmp");
      expect(readFileSync(join(outside, "history.jsonl"), "utf8")).toBe("outside");
    }, 60_000);
  });
});
