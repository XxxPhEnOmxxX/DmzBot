// Every bot process goes through the box (ADR 0012, section 3; Q108, Q199, Q205): in server mode each process a bot's
// work starts is created by box.wrap, or refused (BoxRequiredError) where the box is missing; it never runs loose. Two
// halves. The ratchet reads every place in server/ that creates a process and fails on one nobody classified, on a count
// that moved, and on a bot's spawn that no longer asks for the box. The behaviour cases run the real spawnCli, and the
// Claude and Codex background calls, against a box.wrap that records what it was asked and changes nothing.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CREDENTIAL_DECLARATIONS } from "../credential-declaration.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { runCodexOneShot } from "../drivers/codex-background-text.ts";
import { killCliTree, spawnCli } from "../procs.ts";
import { useClaudeTurns } from "../testing/claude-driver-turns.ts";
import { BoxRequiredError, botBox, type WrappedSpawn } from "./box.ts";
import { planBox, visibleInBox, type BoxPlan, type BoxRequest } from "./plan.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The functions that create a process, by the module they are imported from. */
const CREATORS: ReadonlyArray<{ module: RegExp; names: readonly string[] }> = [
  { module: /^(?:node:)?child_process$/, names: ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"] },
  { module: /(?:^|\/)procs\.ts$/, names: ["spawnCli", "execCli", "execCliBoxed"] },
  { module: /(?:^|\/)oom-score\.ts$/, names: ["spawnBotWork", "spawnWithOomScore"] },
  { module: /(?:^|\/)group-exec\.ts$/, names: ["execFileInGroup", "execFileInGroupAsync"] },
];

/** How a process-creating call is held:
 * - `bot`: a bot's work, created by spawnCli or execCliBoxed asking for the box (owner "bot" or `box`), so box.wrap makes it;
 * - `in-box`: started by a process that already runs in a box (an engine's MCP proxies, the box's own bridge and probe);
 * - `chrome-box`: the Chrome engine's Chrome, which in server mode starts only inside BotBox.browserBox and is refused
 *   without it (decisions.md#contratos-da-tarefa-13-da-05);
 * - `off-in-server-mode`: agent-browser, which server mode never starts (decisions.md#agent-browser-e-14-19);
 * - `server`: the server's own program, or a person's action that is not a bot's work (sign-in, install, a version).
 * `chrome-box` and `off-in-server-mode` name the test that proves them by behaviour. */
type Held = "bot" | "in-box" | "chrome-box" | "off-in-server-mode" | "server";
interface Site { calls: Readonly<Record<string, number>>; held: Held; why: string; proof?: string }
const PROVED: readonly Held[] = ["chrome-box", "off-in-server-mode"];
const AGENT_BROWSER_OFF = "server/browser/agent-browser-server-mode.test.ts";

const SITES: Readonly<Record<string, readonly Site[]>> = {
  "server/bot-box/box-bridge.ts": [{ calls: { spawn: 1 }, held: "in-box", why: "the bridge to the gates, run inside the box" }],
  "server/bot-box/box-check.ts": [{ calls: { spawn: 1 }, held: "server", why: "the operator's box check starts bubblewrap itself" }],
  "server/bot-box/box-probe.ts": [{ calls: { spawnSync: 3 }, held: "in-box", why: "the self-check's probe, run inside the box" }],
  "server/bot-box/detect.ts": [{ calls: { spawnSync: 1 }, held: "server", why: "tries bubblewrap once at start" }],
  "server/bot-box/self-check.ts": [{ calls: { spawn: 2 }, held: "server", why: "the self-check starts a canary and the box itself" }],
  "server/browser/chrome/host-setup.ts": [{ calls: { execFile: 1 }, held: "server", why: "reads the host's Chrome setup" }],
  "server/browser/chrome/install.ts": [{ calls: { execFile: 1 }, held: "server", why: "unpacks a Chrome download" }],
  "server/browser/chrome/launch.ts": [
    { calls: { spawn: 1, spawnBotWork: 1 }, held: "chrome-box", why: "the Chrome engine's Chrome, and the one that reads a binary's identity", proof: "server/browser/chrome/launch.test.ts" },
    { calls: { execFile: 1 }, held: "server", why: "taskkill on Windows" },
  ],
  "server/browser/chrome/launcher.ts": [{ calls: { execFile: 1 }, held: "server", why: "asks a Chrome its version" }],
  "server/browser/chrome/processes.ts": [{ calls: { execFile: 1 }, held: "server", why: "lists the host's processes" }],
  "server/browser/chrome/resolve.ts": [{ calls: { spawnSync: 2 }, held: "server", why: "finds the installed Chrome (registry, osascript)" }],
  "server/browser/chrome/sidecar.ts": [{ calls: { execFile: 1, spawnBotWork: 1 }, held: "off-in-server-mode", why: "agent-browser's `open`", proof: AGENT_BROWSER_OFF }],
  "server/browser/chrome/wrapper.ts": [{ calls: { execFile: 1 }, held: "server", why: "builds the Windows launcher" }],
  "server/browser/cookies/sources.ts": [{ calls: { spawn: 1 }, held: "server", why: "a helper program by absolute path that reads a person's cookie key" }],
  "server/browser/desktop/displays.ts": [{ calls: { spawn: 1, spawnBotWork: 1 }, held: "server", why: "Xvnc, the server's virtual screen" }],
  "server/browser/desktop/policy.ts": [{ calls: { execFileSync: 1 }, held: "server", why: "tries bubblewrap" }],
  "server/browser/display.ts": [{ calls: { execFile: 1 }, held: "server", why: "reads the host's screens" }],
  "server/browser-engine.ts": [{ calls: { execFile: 1, spawn: 3, spawnBotWork: 3 }, held: "off-in-server-mode", why: "agent-browser's commands, version and install", proof: AGENT_BROWSER_OFF }],
  "server/browser-processes.ts": [{ calls: { execFile: 1 }, held: "server", why: "lists the host's processes" }],
  "server/browser-runtime.ts": [{ calls: { spawnCli: 1 }, held: "off-in-server-mode", why: "agent-browser's MCP server", proof: AGENT_BROWSER_OFF }],
  "server/caddy.ts": [{ calls: { spawn: 1, spawnSync: 1 }, held: "server", why: "the server's web front" }],
  "server/checkpoints.ts": [{ calls: { execFile: 1, execFileInGroup: 1 }, held: "server", why: "the server's git over a bot's folder" }],
  "server/cli-probe.ts": [{ calls: { execCli: 1 }, held: "server", why: "an engine's --version" }],
  "server/cli-setup.ts": [{ calls: { spawn: 1 }, held: "server", why: "the CLI's own setup" }],
  "server/cli-updates.ts": [{ calls: { execCli: 1 }, held: "server", why: "an engine's version for updates" }],
  "server/cli.ts": [{ calls: { spawn: 2 }, held: "server", why: "the dmz CLI starting the server" }],
  "server/cloud-clock-keeper.ts": [{ calls: { spawnSync: 1 }, held: "server", why: "a Cloud home's clock" }],
  "server/cloud-home-start.ts": [{ calls: { spawn: 3, spawnSync: 2, spawnWithOomScore: 3 }, held: "server", why: "a Cloud home's start" }],
  "server/drivers/acp/browser-auth.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "an ACP engine's sign-in by browser, run as the bot" }],
  "server/drivers/acp/core.ts": [{ calls: { spawnCli: 2 }, held: "bot", why: "ACP engines: the turn and the background call" }],
  "server/drivers/acp/custom-model-catalog.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "an ACP engine's model list, run as the bot" }],
  "server/drivers/acp/deepseek.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "DeepSeek's query" }],
  "server/drivers/acp/grok-sign-in.ts": [{ calls: { execCli: 1 }, held: "server", why: "Grok's sign-in state" }],
  "server/drivers/acp/hermes.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Hermes' query" }],
  "server/drivers/acp/mistral-vibe.ts": [{ calls: { execFile: 1, execFileSync: 1 }, held: "server", why: "the macOS keychain" }],
  "server/drivers/acp/node-version.ts": [{ calls: { execCli: 1 }, held: "server", why: "node --version" }],
  "server/drivers/acp/opencode-go.ts": [{ calls: { execCliBoxed: 2 }, held: "bot", why: "OpenCode's models" }],
  "server/drivers/acp/opencode-probe.ts": [
    { calls: { spawnCli: 1 }, held: "bot", why: "OpenCode's probe" },
    { calls: { execFile: 1 }, held: "server", why: "git for the probe's folder" },
  ],
  "server/drivers/acp/quiet-status.ts": [{ calls: { execFile: 1 }, held: "server", why: "an engine's status line" }],
  "server/drivers/antigravity-acp.ts": [
    { calls: { spawnCli: 1 }, held: "bot", why: "Antigravity's turn" },
    { calls: { execFile: 1 }, held: "server", why: "the browser preflight helper" },
  ],
  "server/drivers/antigravity-native-login.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Antigravity's sign-in, run as the bot" }],
  "server/drivers/antigravity-processes.ts": [{ calls: { execFile: 1 }, held: "server", why: "lists Antigravity's processes on Windows" }],
  "server/drivers/antigravity-runtime.ts": [{ calls: { execFile: 1 }, held: "server", why: "Antigravity's --version" }],
  "server/drivers/chat-mcp-tools.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "the MCP servers of the providers by API" }],
  "server/drivers/claude-login-auth.ts": [{ calls: { spawnCli: 3 }, held: "server", why: "Claude's sign-in" }],
  "server/drivers/claude-sdk.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Claude: the turn, the keep-warm fork and the background call" }],
  "server/drivers/claude-sign-in.ts": [{ calls: { spawn: 1, spawnSync: 1 }, held: "server", why: "opens the sign-in page" }],
  "server/drivers/codex-catalog.ts": [{ calls: { spawnCli: 1 }, held: "server", why: "Codex's catalog, no conversation" }],
  "server/drivers/codex-identity.ts": [{ calls: { spawnCli: 1 }, held: "server", why: "Codex's account, no conversation" }],
  "server/drivers/codex-login.ts": [{ calls: { execCli: 1 }, held: "server", why: "Codex's sign-in state" }],
  "server/drivers/codex.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Codex's turn" }],
  "server/drivers/device-auth.ts": [{ calls: { spawnCli: 2 }, held: "server", why: "an engine's device sign-in" }],
  "server/drivers/muse-code.ts": [
    { calls: { spawnCli: 1 }, held: "bot", why: "Muse's turn and models" },
    { calls: { execCli: 1 }, held: "server", why: "Muse's --version" },
  ],
  "server/drivers/phone-proxy.ts": [{ calls: { spawn: 1 }, held: "server", why: "adb for a person's phone (off in server mode, Q202)" }],
  "server/drivers/pi-launch.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Pi's turn" }],
  "server/drivers/pi-mcp-extension.ts": [{ calls: { spawn: 1 }, held: "in-box", why: "Pi's MCP extension, inside Pi's box" }],
  "server/drivers/pi-models.ts": [{ calls: { execCliBoxed: 1, spawnCli: 1 }, held: "bot", why: "Pi's models" }],
  "server/drivers/pi.ts": [{ calls: { spawnCli: 1 }, held: "server", why: "Pi's --version" }],
  "server/engine-handshake.ts": [{ calls: { spawnCli: 1 }, held: "server", why: "an engine program's ACP initialize, no session" }],
  "server/engine-install.ts": [{ calls: { execCli: 1, spawnCli: 1 }, held: "server", why: "installs an engine" }],
  "server/engine-npm-update.ts": [{ calls: { execCli: 1 }, held: "server", why: "an engine's version for updates" }],
  "server/engine-records.ts": [{ calls: { execFile: 1, execFileSync: 1 }, held: "server", why: "ps for the engines' records" }],
  "server/engine-standalone.ts": [{ calls: { execFile: 2 }, held: "server", why: "codesign and --version of a downloaded engine" }],
  "server/env-path.ts": [{ calls: { spawn: 1 }, held: "server", why: "the login shell's PATH" }],
  "server/fleet-cli.ts": [{ calls: { execFileSync: 2, spawn: 1 }, held: "server", why: "the fleet CLI" }],
  "server/git/working-copy-state.ts": [{ calls: { spawn: 1 }, held: "server", why: "the server's git over a bot's folder" }],
  "server/github/gh-cli.ts": [{ calls: { spawn: 3, execFile: 1 }, held: "server", why: "the server's gh" }],
  "server/group-exec.ts": [{ calls: { execFile: 1, spawn: 1 }, held: "server", why: "the group runner the server's own programs use" }],
  "server/headless/host-doctor.ts": [{ calls: { execFile: 1 }, held: "server", why: "the headless doctor" }],
  "server/headless/prompt.ts": [{ calls: { spawn: 1 }, held: "server", why: "opens a page for the CLI" }],
  "server/headless/saved-servers.ts": [{ calls: { spawnSync: 1 }, held: "server", why: "the macOS keychain" }],
  "server/host/bitwarden-cli.ts": [{ calls: { execFile: 1 }, held: "server", why: "the Bitwarden CLI" }],
  "server/host/conversation-folder-cleanup.ts": [{ calls: { execFile: 3 }, held: "server", why: "removes a conversation's folder" }],
  "server/host/idle-reclaim.ts": [{ calls: { execFile: 1 }, held: "server", why: "the server's git over a bot's folder" }],
  "server/lent-clone.ts": [{ calls: { spawn: 1 }, held: "server", why: "the server's git clone of a template" }],
  "server/live-codex.ts": [{ calls: { spawnCli: 1 }, held: "server", why: "live voice, only on the local computer (live-access.ts)" }],
  "server/mcp-app-connections.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "an app's MCP server in the chat" }],
  "server/mcp-bridge.ts": [{ calls: { spawn: 2 }, held: "in-box", why: "the MCP bridge, a child of the engine" }],
  "server/mcp-gate.ts": [{ calls: { spawn: 1 }, held: "in-box", why: "the MCP gate, a child of the engine" }],
  "server/mcp-probe.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Test of an MCP server by command, as its bot" }],
  "server/meetings/meetbot.ts": [{ calls: { execFileSync: 4, spawn: 5 }, held: "server", why: "the meeting robot (off in server mode, Q201)" }],
  "server/memory-store.ts": [{ calls: { spawn: 1 }, held: "server", why: "opens a folder on the person's computer" }],
  "server/perf/launch-probe.ts": [{ calls: { child_process: 1 }, held: "server", why: "the startup probe times the module's calls; it starts nothing" }],
  "server/perf/process-sampler.ts": [{ calls: { execFile: 1 }, held: "server", why: "ps for the samples" }],
  "server/phone-screen/session.ts": [{ calls: { execCli: 1, spawnCli: 1 }, held: "server", why: "a person's phone screen (off in server mode, Q202)" }],
  "server/plan-usage.ts": [{ calls: { execFile: 1 }, held: "server", why: "the macOS keychain" }],
  "server/proc-descendants.ts": [{ calls: { execFileSync: 1 }, held: "server", why: "ps" }],
  "server/procs.ts": [{ calls: { spawn: 1, execFile: 2, execFileSync: 1, spawnBotWork: 1 }, held: "server", why: "spawnCli and execCli themselves, ps and taskkill" }],
  "server/server-launcher.ts": [{ calls: { spawn: 1 }, held: "server", why: "starts the server" }],
  "server/skill-burger/executors.ts": [{ calls: { spawnCli: 1 }, held: "bot", why: "Skill Burger's shell and the routine script's" }],
  "server/tailscale.ts": [{ calls: { execFile: 1 }, held: "server", why: "the tailscale CLI" }],
  "server/turn-video.ts": [{ calls: { spawn: 1 }, held: "server", why: "ffmpeg samples a video, file protocol only" }],
  "server/vps-command.ts": [{ calls: { spawnCli: 1 }, held: "server", why: "docker for a VPS" }],
  "server/vps-computer-rpc.ts": [{ calls: { spawn: 1 }, held: "server", why: "ssh to a cloud computer" }],
  "server/vps-computer.ts": [{ calls: { spawn: 1 }, held: "server", why: "ssh tunnel to a cloud computer" }],
  "server/vps-ssh.ts": [{ calls: { execFile: 1, spawn: 1 }, held: "server", why: "ssh to a cloud computer" }],
};

/** The kinds of bot process the spec names (Q108), each by the place that creates it. */
const BOT_PROCESS_KINDS: Readonly<Record<string, string>> = {
  "engines with a shell (Claude)": "server/drivers/claude-sdk.ts",
  "engines with a shell (Codex)": "server/drivers/codex.ts",
  ACP: "server/drivers/acp/core.ts",
  Pi: "server/drivers/pi-launch.ts",
  Antigravity: "server/drivers/antigravity-acp.ts",
  Muse: "server/drivers/muse-code.ts",
  "MCP of the providers by API": "server/drivers/chat-mcp-tools.ts",
  "Skill Burger's shell": "server/skill-burger/executors.ts",
};

interface Found { calls: Record<string, number>; spans: Array<{ name: string; line: number; text: string }> }

function sourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== "testing" && entry.name !== "node_modules") sourceFiles(path, files); }
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) files.push(path);
  }
  return files;
}

/** From the opening parenthesis at `from` to its match, quotes and template text skipped. */
function argumentsAt(text: string, from: number): string {
  let depth = 0, quote: string | null = null;
  for (let at = from; at < text.length; at += 1) {
    const char = text[at]!;
    if (quote) { if (char === "\\") at += 1; else if (char === quote) quote = null; continue; }
    if (char === "\"" || char === "'" || char === "`") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")" && --depth === 0) return text.slice(from, at + 1);
  }
  return text.slice(from);
}

/** Every call of a process-creating function in server/, outside the tests and the test fixtures. */
function processSites(): Map<string, Found> {
  const sites = new Map<string, Found>();
  for (const path of sourceFiles(join(ROOT, "server"))) {
    const text = readFileSync(path, "utf8");
    const local = new Map<string, string>();
    for (const match of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      const creator = match[1] ? undefined : CREATORS.find((entry) => entry.module.test(match[3]!));
      if (!creator) continue;
      for (const part of match[2]!.split(",").map((item) => item.trim()).filter((item) => item && !item.startsWith("type "))) {
        const [name, alias] = part.split(/\s+as\s+/);
        if (creator.names.includes(name!)) local.set(alias ?? name!, name!);
      }
    }
    // A whole child_process imported under a name of its own.
    for (const match of text.matchAll(/import\s+(?:\*\s+as\s+)?(\w+)\s+from\s+["'](?:node:)?child_process["']/g)) local.set(`${match[1]}.*`, "child_process");
    if (!local.size) continue;
    const found: Found = { calls: {}, spans: [] };
    for (const [name, creator] of local) {
      const pattern = name.endsWith(".*") ? new RegExp(`(?<![\\w.])${name.slice(0, -2)}\\b(?!\\s*:)`, "g") : new RegExp(`(?<![\\w.])${name}\\s*\\(`, "g");
      for (const match of text.matchAll(pattern)) {
        const lineStart = text.lastIndexOf("\n", match.index) + 1;
        const before = text.slice(lineStart, match.index);
        if (/^\s*(?:\/\/|\*)/.test(before) || /\b(?:function|import)\s+$/.test(before)) continue;
        if (name.endsWith(".*") && /^\s*import\b/.test(before + match[0])) continue;
        found.calls[creator] = (found.calls[creator] ?? 0) + 1;
        // The call's lines whole: the line it starts on, its arguments and the rest of the line they end on.
        const open = text.indexOf("(", match.index), args = argumentsAt(text, open), end = text.indexOf("\n", open + args.length);
        found.spans.push({ name: creator, line: text.slice(0, match.index).split("\n").length, text: text.slice(lineStart, end < 0 ? text.length : end) });
      }
    }
    if (Object.keys(found.calls).length) sites.set(relative(ROOT, path).split("\\").join("/"), found);
  }
  return sites;
}

const SITES_FOUND = processSites();

describe("the ratchet of process creation in server/", () => {
  it("classifies every place that creates a process, by file and exact count", () => {
    const found = Object.fromEntries([...SITES_FOUND].map(([file, site]) => [file, site.calls]));
    const listed = Object.fromEntries(Object.entries(SITES).map(([file, entries]) => {
      const calls: Record<string, number> = {};
      for (const entry of entries) for (const [name, count] of Object.entries(entry.calls)) if (count) calls[name] = (calls[name] ?? 0) + count;
      return [file, calls];
    }));
    expect(found).toEqual(listed);
  });

  it("a bot's spawn asks for the box: owner \"bot\" or `box` in its call", () => {
    const unboxed: string[] = [];
    for (const [file, entries] of Object.entries(SITES)) {
      const bot = new Set(entries.filter((entry) => entry.held === "bot").flatMap((entry) => Object.keys(entry.calls)));
      for (const span of SITES_FOUND.get(file)?.spans ?? []) {
        if (!bot.has(span.name)) continue;
        if (!["spawnCli", "execCliBoxed"].includes(span.name) || !/\bbox\b|["']bot["']|\bowner\b/.test(span.text)) unboxed.push(`${file}:${span.line}`);
      }
    }
    expect(unboxed).toEqual([]);
  });

  it("a creating function is never split between a bot's work and anything else in one file", () => {
    for (const [file, entries] of Object.entries(SITES)) {
      const bot = entries.filter((entry) => entry.held === "bot").flatMap((entry) => Object.keys(entry.calls));
      const other = entries.filter((entry) => entry.held !== "bot").flatMap((entry) => Object.keys(entry.calls));
      expect(bot.filter((name) => other.includes(name)), file).toEqual([]);
    }
  });

  it("a browser's site that is not the server's own names the test that proves it, and that test names the site", () => {
    const unproved: string[] = [];
    for (const [file, entries] of Object.entries(SITES)) {
      for (const entry of entries.filter((item) => PROVED.includes(item.held))) {
        const proof = entry.proof ? join(ROOT, entry.proof) : null;
        if (!proof || !existsSync(proof) || !readFileSync(proof, "utf8").includes(file)) unproved.push(`${file} (${entry.held})`);
      }
    }
    expect(unproved).toEqual([]);
  });

  it("no browser site is left for later: agent-browser's are off in server mode and the Chrome engine's are boxed", () => {
    const held = (file: string) => SITES[file]?.map((entry) => entry.held) ?? [];
    for (const file of ["server/browser-engine.ts", "server/browser-runtime.ts", "server/browser/chrome/sidecar.ts"]) expect(held(file), file).toEqual(["off-in-server-mode"]);
    expect(held("server/browser/chrome/launch.ts")).toContain("chrome-box");
  });

  it("each kind of bot process the spec names is held as a bot's work", () => {
    for (const [kind, file] of Object.entries(BOT_PROCESS_KINDS)) expect(SITES[file]?.some((entry) => entry.held === "bot"), kind).toBe(true);
  });

  it("the providers by API keep running in the server: their driver modules create no process", async () => {
    const builtIn = readFileSync(join(ROOT, "server/drivers/builtIn.ts"), "utf8");
    const imports = [...builtIn.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*"\.\/([^"]+)"/g)].map((match) => ({ name: match[1]!, path: match[2]! }));
    const inServer = BUILT_IN_DRIVERS.filter((driver) => CREDENTIAL_DECLARATIONS[driver.driverKind]?.inServer);
    expect(inServer.length).toBeGreaterThan(0);
    for (const driver of inServer) {
      let module: string | undefined;
      for (const entry of imports) {
        if ((await import(`../drivers/${entry.path}`) as Record<string, unknown>)[entry.name] === driver) module = `server/drivers/${entry.path}`;
      }
      expect(module, driver.driverKind).toBeDefined();
      expect(SITES_FOUND.has(module!), driver.driverKind).toBe(false);
    }
  });
});

/** A box.wrap that records each request and runs the process unchanged. */
function recordingWrap() {
  return vi.spyOn(botBox, "wrap").mockImplementation((request: BoxRequest): WrappedSpawn => ({
    command: request.command, args: [...request.args],
    env: Object.fromEntries(Object.entries(request.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
    plan: {} as BoxPlan, token: null, release: () => {}, unbrokered: [], extraFds: [],
  }));
}

/** The box keeps /tmp its own (an empty tmpfs): a background call's folder in the system's temp folder is bound back
 * after it, read-write, or the call would start in a folder its box does not have. */
function expectFolderInBox(request: BoxRequest): void {
  const plan = planBox({ dataDir: "/srv/dmz/.dmzbot", home: "/srv/dmz", codeRoots: [], engineRoots: [], bridges: [] }, request);
  const cwd = resolve(request.cwd!);
  expect(visibleInBox(plan, cwd)).toBe("rw");
  const tmp = plan.mounts.findIndex((mount) => mount.kind === "tmpfs" && mount.target === "/tmp");
  const bound = plan.mounts.findIndex((mount) => mount.kind === "bind" && mount.target === cwd);
  expect(tmp).toBeGreaterThanOrEqual(0);
  expect(bound).toBeGreaterThan(tmp);
}

const quiet = () => {};
const scratch = mkdtempSync(join(tmpdir(), "dmz-every-bot-process-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The box as a server whose box is required and did not start (or the box as it was, with `required` false). */
async function boxRequiredAndMissing(required: boolean): Promise<void> {
  await botBox.start({
    dataDir: join(scratch, "data"), home: scratch, port: 0, denyEnv: new Set(), log: quiet,
    env: required ? { DMZ_MODE: "server", DMZ_BOT_BOX: "required" } : {},
    detect: () => ({ box: "off", reason: "no-bwrap", tools: null }),
  });
}

function exited(child: ReturnType<typeof spawnCli>): Promise<number | null> {
  return new Promise((done) => child.once("close", (code) => done(code)));
}

const NODE_EXIT = [process.execPath, ["-e", "process.exit(0)"]] as const;

describe("in server mode, every bot process is created by box.wrap", () => {
  beforeEach(() => { vi.stubEnv("DMZ_MODE", "server"); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("a bot's engine and a spawn that asks for the box go through box.wrap", async () => {
    const wrap = recordingWrap();
    await exited(spawnCli(NODE_EXIT[0], [...NODE_EXIT[1]], { stdio: ["pipe", "pipe", "pipe"] }, "bot"));
    await exited(spawnCli(NODE_EXIT[0], [...NODE_EXIT[1]], { stdio: ["pipe", "pipe", "pipe"], botWork: true, box: { engine: "claudeAgent" } }));
    expect(wrap).toHaveBeenCalledTimes(2);
    expect(wrap.mock.calls.map(([request]) => request.command)).toEqual([NODE_EXIT[0], NODE_EXIT[0]]);
  });

  it("a sign-in, an engine install and a VPS command are not a bot's process", async () => {
    const wrap = recordingWrap();
    await exited(spawnCli(NODE_EXIT[0], [...NODE_EXIT[1]], { stdio: ["pipe", "pipe", "pipe"] }));
    await exited(spawnCli(NODE_EXIT[0], [...NODE_EXIT[1]], { stdio: ["pipe", "pipe", "pipe"] }, "dmzbot"));
    expect(wrap).not.toHaveBeenCalled();
  });

  describe("without the box", () => {
    beforeEach(() => boxRequiredAndMissing(true));
    afterEach(() => boxRequiredAndMissing(false));

    it("a bot's process is refused with BoxRequiredError and never runs loose", () => {
      expect(() => spawnCli(NODE_EXIT[0], [...NODE_EXIT[1]], { stdio: ["pipe", "pipe", "pipe"] }, "bot")).toThrow(BoxRequiredError);
      expect(() => spawnCli(NODE_EXIT[0], [...NODE_EXIT[1]], { stdio: ["pipe", "pipe", "pipe"], botWork: true, box: { engine: "codex" } })).toThrow(BoxRequiredError);
    });

    it("the Codex background call is refused too", async () => {
      const log = join(scratch, "codex-refused.ndjson");
      await expect(runCodexOneShot({ spawn: spawnCli, kill: killCliTree, cli: FAKE_CODEX, env: { ...process.env, FAKE_CODEX_TEXT_LOG: log }, prompt: "summarize", model: "gpt-6-luna", providerArgs: [] }))
        .rejects.toThrow(BoxRequiredError);
      expect(() => readFileSync(log, "utf8")).toThrow();
    });
  });

  it("the Codex background call runs in the box, in its own folder", async () => {
    const wrap = recordingWrap();
    await expect(runCodexOneShot({ spawn: spawnCli, kill: killCliTree, cli: FAKE_CODEX, env: { ...process.env, FAKE_CODEX_TEXT_REPLY: "summary" }, prompt: "summarize", model: "gpt-6-luna", providerArgs: [] }))
      .resolves.toBe("summary");
    expect(wrap).toHaveBeenCalledTimes(1);
    expect(wrap.mock.calls[0]![0]).toMatchObject({ engine: "codex", cwd: expect.stringContaining("dmz-codex-background-") });
    expectFolderInBox(wrap.mock.calls[0]![0]);
  });
});

const FAKE_CODEX = join(ROOT, "server", "testing", "fake-codex-app-server.ts");

describe("the Claude background call", () => {
  const fx = useClaudeTurns();
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("runs in the box in server mode, in its own folder", async () => {
    vi.stubEnv("DMZ_MODE", "server");
    await fx.create();
    const wrap = recordingWrap();
    await expect(fx.instance.generateText!("summarize")).resolves.toBe("fake generated text");
    expect(wrap).toHaveBeenCalledTimes(1);
    expect(wrap.mock.calls[0]![0]).toMatchObject({ engine: "claudeAgent", cwd: expect.stringContaining("dmz-claude-background-") });
    expectFolderInBox(wrap.mock.calls[0]![0]);
  });

  it("is refused without the box in server mode", async () => {
    vi.stubEnv("DMZ_MODE", "server");
    await fx.create();
    const dump = join(fx.scratch, "refused.json");
    process.env.FAKE_CLAUDE_DUMP = dump;
    await boxRequiredAndMissing(true);
    try {
      await expect(fx.instance.generateText!("summarize")).rejects.toThrow(/requires the bots' sandbox/);
      expect(() => readFileSync(dump, "utf8")).toThrow();
    } finally {
      await boxRequiredAndMissing(false);
    }
  });

  it("local mode does not change: no box for it", async () => {
    await fx.create();
    const wrap = recordingWrap();
    await expect(fx.instance.generateText!("summarize")).resolves.toBe("fake generated text");
    expect(wrap).not.toHaveBeenCalled();
  });
});

describe("local mode does not change", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("the Codex background call asks for no box", async () => {
    const wrap = recordingWrap();
    await expect(runCodexOneShot({ spawn: spawnCli, kill: killCliTree, cli: FAKE_CODEX, env: { ...process.env, FAKE_CODEX_TEXT_REPLY: "summary" }, prompt: "summarize", model: "gpt-6-luna", providerArgs: [] }))
      .resolves.toBe("summary");
    expect(wrap).not.toHaveBeenCalled();
  });
});
