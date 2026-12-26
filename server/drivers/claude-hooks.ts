import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, normalize } from "node:path";

import { writeFileAtomicIfChanged } from "../atomic.ts";

/** Hooks for the private --settings file. Claude Code runs each command with the event JSON on
 * stdin and applies any hookSpecificOutput it prints. */
export function claudeHookSettings(helperPath: string, platform: NodeJS.Platform = process.platform): Record<string, unknown> {
  // Claude Code runs `command` as a shell line: sh on macOS and Linux; on Windows Git Bash, or PowerShell
  // when Git Bash is missing, and the two quote differently. Given `args` (2.1.139), it starts `command` itself.
  // JSON quoting is not shell quoting: $(), backticks and $names expand inside double quotes.
  const hook = platform === "win32"
    ? { type: "command", command: process.execPath, args: [helperPath], timeout: 5 }
    : { type: "command", command: [process.execPath, helperPath].map(path => `'${path.replace(/'/g, "'\\''")}'`).join(" "), timeout: 5 };
  // Claude Code holds a tool's result until its synchronous hooks exit, and every hook starts a process (on Windows the
  // whole Electron binary). An async hook holds nothing; 2.1.308 still kills one at its timeout (2.1.325 does not), so it
  // gets room for a slow start. The matchers keep a process from starting for events whose reply the harness never sends.
  return {
    PostToolUse: [{ matcher: "", hooks: [{ ...hook, async: true, timeout: 60 }] }],
    PostToolUseFailure: [{ matcher: "Bash", hooks: [hook] }],
    PreCompact: [{ matcher: "", hooks: [hook] }],
    SessionStart: [{ matcher: "compact", hooks: [hook] }],
  };
}

const shellWord = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;

/** The door before the person's own MCP servers (hooks/mcp-door-hook.ts), written into a turn's private settings.
 * Security: Claude Code lets a call run when its hook crashes, is missing or passes its timeout, so the line ends in
 * `|| exit 2` and the helper gives up long before the timeout; `disableAllHooks` is set back here because the bot can
 * write its folder's settings, which would turn every hook off. */
export function claudeDoor(input: {
  own: Record<string, unknown>; env: NodeJS.ProcessEnv; door: { url: string; token: string } | undefined; servers: readonly string[];
  tokenFile: string; spare: boolean; helperPath: string; platform?: NodeJS.Platform;
}): void {
  const { own, env, door, servers, tokenFile, spare, helperPath, platform = process.platform } = input;
  if (!door || !servers.length) return;
  mkdirSync(dirname(tokenFile), { recursive: true, mode: 0o700 });
  if (!spare) writeFileAtomicIfChanged(tokenFile, door.token, { mode: 0o600, durable: false });
  env.DMZ_MCP_DOOR_URL = door.url;
  env.DMZ_MCP_DOOR_TOKEN_FILE = tokenFile;
  // in the packaged app process.execPath is Electron — run the helper as node
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
  const hook = platform === "win32"
    ? { type: "command", command: process.execPath, args: [helperPath, ...servers], timeout: 90 }
    : { type: "command", command: `${[process.execPath, helperPath, ...servers].map(shellWord).join(" ")} || exit 2`, timeout: 90 };
  const hooks = (own.hooks ?? {}) as Record<string, unknown[]>;
  const matcher = `mcp__(?:${servers.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})__.*`;
  own.hooks = { ...hooks, PreToolUse: [...(hooks.PreToolUse ?? []), { matcher: `${matcher}|ReadMcpResourceTool`, hooks: [hook] }],
    PostToolUse: [...(hooks.PostToolUse ?? []), { matcher, hooks: [hook] }] };
  own.disableAllHooks = false;
}

export function resolveClaudeConfigDir(configDir?: string, env: NodeJS.ProcessEnv = process.env): string {
  const home = env.HOME || env.USERPROFILE || homedir();
  const configured = configDir?.trim() || env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");
  const expanded = configured === "~" ? home : configured.startsWith("~/") ? join(home, configured.slice(2)) : configured;
  if (!isAbsolute(expanded) || /[\p{Cc}\p{Cf}]/u.test(expanded)) {
    throw new Error("claude: configDir must be an absolute path or start with ~/");
  }
  return normalize(expanded);
}

/** DMZ_CLAUDE_USER_HOOKS=1: the user's own hooks from ~/.claude/settings.json join the turn, event by event,
 * after the app's helper hooks. The rest of the user config stays out (strict MCP config, skills, agents,
 * memory); a missing or malformed file is ignored. */
export function withUserClaudeHooks(hooks: Record<string, unknown> | undefined, env: NodeJS.ProcessEnv): Record<string, unknown> | undefined {
  let user: Record<string, unknown>;
  try {
    const parsed = JSON.parse(readFileSync(join(resolveClaudeConfigDir(undefined, env), "settings.json"), "utf8")) as { hooks?: unknown };
    if (!parsed.hooks || typeof parsed.hooks !== "object" || Array.isArray(parsed.hooks)) return hooks;
    user = parsed.hooks as Record<string, unknown>;
  } catch {
    return hooks;
  }
  const merged: Record<string, unknown> = { ...hooks };
  for (const [event, entries] of Object.entries(user)) {
    if (!Array.isArray(entries)) continue;
    const known = Array.isArray(merged[event]) ? (merged[event] as unknown[]) : [];
    merged[event] = [...known, ...entries.filter((entry) => !!entry && typeof entry === "object")];
  }
  return merged;
}
