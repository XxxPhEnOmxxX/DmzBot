import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { AGENTS_MCP_ENV } from "../drivers/agents-mcp-env.ts";
import { BOX_ENV_NAMES, BOX_ENV_NEVER, BOX_ENV_DMZ_NAMES, BOX_ENV_DMZ_PREFIXES, boxEnvironment, boxEnvironmentAllows, instanceEnvNames, spawnAllowEnv } from "./env.ts";

/** Every other `DMZ_` name the server's code knows: decided to stay on the server, never in a bot's environment. A name
 * ending in `_` is a family (`DMZ_CLOUD_*`). */
const SERVER_ONLY_DMZ: ReadonlySet<string> = new Set([
  // A slow server's saved answers live in the server's data folder, which a box does not show: a boxed bot's proxies
  // wait for their servers as before (mcp-list-front.ts).
  "DMZ_MCP_LIST_CACHE", "DMZ_MCP_LIST_WAIT_MS",
  // Only the desktop app reads it now (electron/android-device.mjs); the USB phone left the server and its boxes (2026-12-14-26).
  "DMZ_ADB_PATH",
  // Where the backup leaves how it went: the server alone reads it, to warn who manages the bots (server-backup-alert.ts).
  "DMZ_BACKUP_STATUS_DIR",
  "DMZ_COMPOSIO_WEB", "DMZ_ACP_LIMIT_QUIET_MS", "DMZ_ACP_NO_SIGNS_STOP_MS", "DMZ_ACP_PLAN_LINES", "DMZ_ACP_QUIET_NOTICE_MS",
  "DMZ_ACP_QUIET_TICK_MS", "DMZ_TASK_WORKSPACE_RETENTION", "DMZ_DATA_CLEANUP", "DMZ_CONVERSATION_FOLDER_CLEANUP", "DMZ_ORPHAN_SWEEP", "DMZ_ORPHAN_SWEEP_MAX_SHARE", "DMZ_IDLE_RECLAIM", "DMZ_CLOUD_TURN_CAP", "DMZ_ACP_SESSION_IDLE_", "DMZ_ACP_SHARED_RECYCLE_MS", "DMZ_ADMIN_", "DMZ_ADMIN_MEMBERSHIP",
  "DMZ_ADMIN_URL", "DMZ_ADMIN_WORKSPACE", "DMZ_AGENT_BROWSER_PATH", "DMZ_AGY_RUNTIMES", "DMZ_AGY_STOP", "DMZ_AI_CHECKS", "DMZ_ANTHROPIC_API_KEY", "DMZ_ANTIGRAVITY_NATIVE_CLI",
  "DMZ_ANTHROPIC_API_URL", "DMZ_APP_VERSION", "DMZ_GROK_BUILD_DIR", "DMZ_GROK_BUILD_TEST_SDK", "DMZ_ATTACHMENTS_MAX_BYTES", "DMZ_AZURE_OPENAI_LIVE_DEPLOYMENT",
  "DMZ_AZURE_OPENAI_LIVE_ENDPOINT", "DMZ_BACKGROUND_TEXT_MAX", "DMZ_BENCH", "DMZ_BOAT_API", "DMZ_BOAT_SIGN_IN", "DMZ_CLOUD_FOCUS_WAKE", "DMZ_ENGINE_PRESTART", "DMZ_BOTS_FULL_SAVE", "DMZ_BOTS_SAVE_CHECK", "DMZ_THREAD_ROWS", "DMZ_THREAD_ROWS_CHECK", "DMZ_REGISTRY_RECOVERY", "DMZ_BOT_BOX", "DMZ_BOX_SELF_CHECK_MUTATE", "DMZ_SERVER_IMAGE", "DMZ_BOT_MEMORY_MAX_MB", "DMZ_BOX_CANARY", "DMZ_BRAND_FILE",
  "DMZ_BROWSER_CGROUP", "DMZ_BROWSER_CONNECTION", "DMZ_BROWSER_HOLD_IDLE_MS", "DMZ_BROWSER_IDLE_HANDOVER_MS", "DMZ_BROWSER_LANG", "DMZ_BROWSER_LEGACY_SHELL", "DMZ_HOST_LOCALE",
  "DMZ_BROWSER_MAX_RUNNING", "DMZ_BROWSER_MEMORY_MAX", "DMZ_BROWSER_SANDBOX", "DMZ_BROWSER_SCREEN", "DMZ_BROWSER_TIMEZONE", "DMZ_BROWSER_TIMING",
  "DMZ_CACHE_CAP_APP", "DMZ_CACHE_CAP_TOOLS", "DMZ_CACHE_ROOT", "DMZ_CACHE_SWEEP", "DMZ_CADDY_PATH", "DMZ_CARTESIA_API_KEY", "DMZ_CHECKPOINT_GIT_MAX", "DMZ_CHROME_PATH", "DMZ_CLAUDE_AUTOCOMPACT",
  "DMZ_CLAUDE_INHERIT_USER_CONFIG", "DMZ_CLAUDE_SESSION_IDLE_", "DMZ_CLAUDE_USER_HOOKS", "DMZ_CLI_OWNER_STDIN", "DMZ_CLI_PREFIX", "DMZ_CLINE_PROVIDER",
  "DMZ_CLOUDFLARED_PATH", "DMZ_CLOUD_", "DMZ_CLOUD_ADMIN_URL", "DMZ_CLOUD_AI_TOKEN", "DMZ_CLOUD_AI_URL",
  "DMZ_CLOUD_BOAT_TOKEN", "DMZ_CLOUD_BOAT_URL", "DMZ_CLOUD_BROWSER", "DMZ_CLOUD_BROWSER_RUNNER", "DMZ_CLOUD_BOOTSTRAP_SECRET", "DMZ_CLOUD_CAPS_DROPPED",
  "DMZ_CLOUD_CLIENT_IP_HEADER", "DMZ_CLOUD_COMPUTER_AUTO_REPLACE", "DMZ_CLOUD_COMPUTER_DEAD_CONFIRM_MS", "DMZ_CLOUD_COMPUTER_IDLE_MS", "DMZ_CLOUD_COMPUTER_START_BUDGET_MS",
  "DMZ_CLOUD_CONNECTED_APPS_GRANT", "DMZ_CLOUD_DECIDER_TOKEN", "DMZ_CLOUD_DECIDER_URL", "DMZ_CLOUD_EDGE_ACME_EMAIL",
  "DMZ_CLOUD_EDGE_ACME_FALLBACK_ONLY", "DMZ_CLOUD_EDGE_BIN", "DMZ_CLOUD_EDGE_CERT_ISSUERS",
  "DMZ_CLOUD_EDGE_CLIENT_IP_HEADER", "DMZ_CLOUD_EDGE_CONFIG", "DMZ_CLOUD_EDGE_HOLD", "DMZ_CLOUD_EDGE_STORAGE",
  "DMZ_CLOUD_EDGE_TLS", "DMZ_CLOUD_EDGE_TRUSTED_PROXIES", "DMZ_CLOUD_EXPORT_ONLY", "DMZ_CLOUD_HARDEN", "DMZ_CLOUD_HOSTING_TOKEN", "DMZ_CLOUD_HOSTING_URL",
  "DMZ_CLOUD_HOME", "DMZ_CLOUD_IMAGE", "DMZ_CLOUD_LEGACY_ORIGINS", "DMZ_CLOUD_MACHINE_ID", "DMZ_CLOUD_MOVES",
  "DMZ_CLOUD_PUBLIC_HOST", "DMZ_CLOUD_ROLE", "DMZ_CLOUD_SECRETS_FD", "DMZ_CLOUD_CLOCK_FD", "DMZ_CLOUD_STAGING",
  "DMZ_CLOUD_STOPPED_HOLD_DAYS", "DMZ_CLOUD_TEAM_ID", "DMZ_CLOUD_TEAM_LANGUAGE", "DMZ_CLOUD_TEAM_NAME",
  "DMZ_CLOUD_TRUSTED_PROXIES", "DMZ_CLOUD_TUNNEL_BIN", "DMZ_CLOUD_TUNNEL_TOKEN", "DMZ_CLOUD_VOICE_TOKEN",
  "DMZ_CLOUD_VOICE_URL", "DMZ_CLOUD_X_TOKEN", "DMZ_CLOUD_X_URL", "DMZ_CODEX_LAUNCH_SLOTS", "DMZ_CODEX_SESSION_IDLE_", "DMZ_CODEX_SESSION_KEEP", "DMZ_COMPANION_DIR", "DMZ_PI_SESSION_KEEP",
  "DMZ_COMPANION_HOSTED_URL", "DMZ_COMPANION_INTERNAL_ORIGIN", "DMZ_COMPANION_PORT", "DMZ_COMPANION_ROUTES",
  "DMZ_COMPANION_TAILNET_NAME", "DMZ_COMPOSIO_API", "DMZ_COMPOSIO_BROKER_TOKEN",
  "DMZ_COMPOSIO_TOOLKITS_API", "DMZ_COMPOSIO_WEB", "DMZ_COMPUTER_CALL_ACT_WITHIN_MS",
  "DMZ_COMPUTER_CALL_WAIT_MS", "DMZ_COMPUTER_WAIT_MAX_MS", "DMZ_CONTROL_PLANE_URL", "DMZ_CONTROL_PORT",
  "DMZ_CREDENTIAL_STORE", "DMZ_CUSTOM_DECIDER_KEY", "DMZ_CUSTOM_IMAGE_KEY", "DMZ_CUSTOM_LIVE_ENDPOINT", "DMZ_CUSTOM_LIVE_MODEL", "DMZ_DATA_DIR", "DMZ_DECISION_RETENTION_DAYS",
  "DMZ_DEEPSEEK_API_KEY", "DMZ_DEEPSEEK_SPEECH_API", "DMZ_DESKTOP_LAUNCH_ID", "DMZ_DESKTOP_PARENT",
  "DMZ_CLAUDE_SIGN_IN", "DMZ_DISABLE_ANNOUNCEMENTS", "DMZ_UPGRADE_PROMPTS", "DMZ_DISABLE_MODEL_MANIFEST_FETCH", "DMZ_DUCKDB_DIR", "DMZ_DUCKDB_MAX_TEMP_SIZE",
  "DMZ_DUCKDB_MEMORY_LIMIT", "DMZ_DUCKDB_TOTAL_MEMORY_FRACTION", "DMZ_ELEVENLABS_API", "DMZ_ENGINE_SESSION_SWEEP", "DMZ_ENGINE_TAG",
  "DMZ_ENVIRONMENT_LABEL", "DMZ_EOF", "DMZ_EXTENSION_IDS", "DMZ_EVENT_LOG_BATCH_LINES", "DMZ_EVENT_LOG_DRAIN_THREADS", "DMZ_EVENT_LOG_QUEUE_BYTES", "DMZ_EVENT_LOG_QUEUE_EVENTS",
  "DMZ_FIRST_REPLY_NOTICE_MS", "DMZ_FISH_AUDIO_API", "DMZ_FISH_AUDIO_API_KEY", "DMZ_FISH_LIVE_AGENT_ID", "DMZ_FISH_LIVE_URL", "DMZ_FLEET_SOCKET", "DMZ_GATE_",
  "DMZ_GEMINI_API_KEY", "DMZ_GEMINI_IMAGE_KEY", "DMZ_GEMINI_LIVE_MODEL", "DMZ_GEMINI_LIVE_URL", "DMZ_GEMINI_TTS_API", "DMZ_GOAL_WAIT_MAX_MS",
  "DMZ_GET_WRITES", "DMZ_GREENFERENCE_API_KEY", "DMZ_GROQ_API_KEY", "DMZ_HANDOFF_MAX_FAILURES", "DMZ_HANDOFF_MAX_TURNS", "DMZ_HELPER_INSTANCE", "DMZ_HELPER_MODEL", "DMZ_HOOKS", "DMZ_HOOK_",
  "DMZ_HOSTED_", "DMZ_HOSTED_MODELS", "DMZ_HOSTED_MODEL_TOKEN", "DMZ_HOSTED_MODEL_URL", "DMZ_IDLE_ENGINES_MAX", "DMZ_IMAGE", "DMZ_IMAGE_ENGINES", "DMZ_INSTALLED_BY", "DMZ_INSTALLATION_CREDENTIAL",
  "DMZ_JEV_API_KEY", "DMZ_LAN", "DMZ_LAUNCHER_PATH", "DMZ_LAUNCHER_SOURCE", "DMZ_LINUX_GPU", "DMZ_LIVE_PROVIDER", "DMZ_LOCAL_VM_UPDATE_WAIT_MS", "DMZ_LOCAL_VM_PATH_MAP",
  "DMZ_LOOPBACK_TRUST", "DMZ_LOOP_GUARD", "DMZ_LOOP_GUARD_STOP_AT", "DMZ_LOOP_GUARD_UNATTENDED_STOP_AT", "DMZ_META_API_KEY", "DMZ_MINIMAX_API_KEY", "DMZ_MODE", "DMZ_MODELGO_API_KEY", "DMZ_NETLIFY_API_URL", "DMZ_OPENAI_API_KEY",
  "DMZ_OPENAI_IMAGE_KEY", "DMZ_OPENAI_LIVE_KEY", "DMZ_OPENAI_LIVE_URL", "DMZ_OPENROUTER_API_KEY",
  "DMZ_OPENROUTER_DECIDER_KEY", "DMZ_OWN_MCP_HTTP", "DMZ_SESSION_TOOL_BUDGET", "DMZ_PERSON_FIRST_MS", "DMZ_PHONE_SECRET_PUBLIC_KEY", "DMZ_PORT", "DMZ_SERVES_TUNNEL", "DMZ_POSTIZ_API_KEY",
  "DMZ_POSTIZ_CLOUD_URL", "DMZ_PROCESS_ID", "DMZ_PUBLIC_IPV4", "DMZ_PUBLIC_URL", "DMZ_PUSH_CREDENTIAL", "DMZ_QUOTA_SWITCH",
  "DMZ_REPLAY_TOOL_HISTORY", "DMZ_ROOM_SESSIONS", "DMZ_SAFETY_FLOOR", "DMZ_SERVE_READY_TIMEOUT_MS", "DMZ_SERVER_COMPILE_CACHE", "DMZ_SERVER_NAME",
  "DMZ_SERVER_UPDATE_DIR",
  "DMZ_SESSION_IDLE_MIN_MS", "DMZ_SESSION_IDLE_MS", "DMZ_SESSION_MAX_DAYS", "DMZ_SESSION_TTL_DAYS",
  "DMZ_SIGNIN_EMAILS", "DMZ_SIGNIN_MEMBER_EMAILS", "DMZ_SIGNIN_SMTP_FROM",
  "DMZ_SIGNIN_SMTP_URL", "DMZ_SKILLS_DIR", "DMZ_SMOKE_BUNDLED_CUA", "DMZ_SMOKE_CUA", "DMZ_SMOKE_KEEP_OPEN",
  "DMZ_SMOKE_TEST", "DMZ_SSE_HEARTBEAT_MS", "DMZ_STATIC_DIR", "DMZ_SYNC_ROOT", "DMZ_TAILNET_ADDRESSES", "DMZ_TAILNET_CUSTOM_DOMAIN", "DMZ_TAILNET_NAME", "DMZ_TAILNET_SERVED", "DMZ_TEAM_AWAY_WINDOW_MS", "DMZ_TOOL_RESULTS_SWEEP",
  "DMZ_TEAM_PRESENCE_GRACE_MS", "DMZ_TEST_BOT_BOX_KEY", "DMZ_TEST_COMPANY_APPS", "DMZ_TEST_COOKIE_KEY", "DMZ_TEST_DISK_READING", "DMZ_TEST_INTERNAL_CAPABILITY_KEY", "DMZ_TEST_ORG_LIBRARY_KEY", "DMZ_TEST_PERSONAL_BOX",
  "DMZ_TEST_PLAN_USAGE_FILE", "DMZ_TEST_TAILNET_STAND_IN", "DMZ_THREAD_CACHE_MB", "DMZ_THREAD_LOG_CAP", "DMZ_THREAD_LOG_CUT", "DMZ_THREAD_LOG_SWEEP", "DMZ_TOOL_STALL_MS", "DMZ_TREG_KEY", "DMZ_TREG_URL", "DMZ_TTS_DEFAULT_VOICE",
  "DMZ_TTS_KEY", "DMZ_TUNNEL_ORIGIN_PORT", "DMZ_TUNNEL_SOCKET", "DMZ_TURNS_MAX_RUNNING", "DMZ_TURN_STALL_MS", "DMZ_UNATTENDED_TURN_MAX_DENIALS", "DMZ_UNATTENDED_TURN_MAX_MS", "DMZ_UNATTENDED_TURN_MAX_REQUESTS", "DMZ_UNDER_IMAGE_INIT", "DMZ_UPDATE_CHANNEL", "DMZ_UPDATE_INSTALL",
  "DMZ_USAGE_CAP_DAILY_TOKENS", "DMZ_USAGE_CAP_DAILY_USD", "DMZ_USAGE_CAP_MONTHLY_TOKENS", "DMZ_USAGE_CAP_MONTHLY_USD",
  "DMZ_USAGE_CAP_STOPS", "DMZ_USAGE_DATA_OPTED_OUT", "DMZ_TELEMETRY", "DMZ_DAILY_CHECKIN", "DMZ_OFF_THE_GRID", "DMZ_USER_DATA", "DMZ_WARM_SUMMARY", "DMZ_WARM_SUMMARY_TIME_SCALE", "DMZ_BOARD_TIME_SCALE", "DMZ_WEBHOOK_PORT", "DMZ_WEBHOOK_PUBLIC_URL", "DMZ_WEBHOOK_SOCKET",
  "DMZ_WORKERS_AI_TOKEN", "DMZ_XAI_TTS_API",
  "DMZ_BURST_PART_MAX_RESTARTS", "DMZ_INCIDENT_TURNS_PER_HOUR", "DMZ_ROUTINE_FAILURES_BEFORE_SPACING", "DMZ_ROUTINE_FAILURE_SPACING_MAX_MS",
  "DMZ_ROUTINE_FAILURE_SPACING_MS", "DMZ_ROUTINE_GOAL_RUN_LIMIT_HOURS", "DMZ_ROUTINE_RESTART_STAGGER_MS", "DMZ_ROUTINE_RUN_LIMIT_HOURS",
  "DMZ_STARTUP_ROUTINE_GAP_MS",
]);

const ROOT = new URL("../../", import.meta.url);

/** The `DMZ_` names in the code the server runs, and in what starts it (the desktop app). */
function knownDmzNames(): string[] {
  const files = execFileSync("git", ["ls-files", "server", "shared", "packages"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((file) => /\.(?:ts|mts|mjs|cjs|js)$/.test(file) && !/\.test\.|\/testing\/|node-test/.test(file));
  const names = new Set<string>();
  for (const file of files) for (const match of readFileSync(new URL(file, ROOT), "utf8").matchAll(/\bDMZ_[A-Z0-9_]+\b/g)) names.add(match[0]);
  return [...names].sort();
}

describe("the box's environment allow-list", () => {
  it("keeps what an engine needs and drops the server's own settings and the control plane", () => {
    const kept = boxEnvironment({
      PATH: "/usr/bin", HOME: "/data", LANG: "C.UTF-8", TZ: "Europe/Berlin", LC_ALL: "C", TERM: "xterm",
      ANTHROPIC_API_KEY: "sk-ant-1", ANTHROPIC_BASE_URL: "http://127.0.0.1:18080/b/t/anthropic", CLAUDE_CONFIG_DIR: "/data/.claude",
      OPENAI_API_KEY: "sk-1", CODEX_HOME: "/data/.codex", DMZ_HOOK_URL: "http://127.0.0.1:8799/api/internal/hook", DMZ_COMMS_TOKEN: "cap",
      HTTPS_PROXY: "http://127.0.0.1:3128", NO_PROXY: "127.0.0.1", NPM_CONFIG_LOGLEVEL: "error", ELECTRON_RUN_AS_NODE: "1",
      DMZ_CLOUD_BOOTSTRAP_SECRET: "s", DMZ_CLOUD_MACHINE_ID: "m", DMZ_CLOUD_ADMIN_URL: "https://a",
      DMZ_DATA_DIR: "/data/.dmzbot", DMZ_PORT: "8799", DMZ_LOOPBACK_TRUST: "owner", AWS_SECRET_ACCESS_KEY: "aws", SSH_AUTH_SOCK: "/x",
      SOME_RANDOM_NAME: "x", EMPTY: undefined,
    });
    expect(Object.keys(kept).sort()).toEqual([
      "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "DMZ_COMMS_TOKEN", "DMZ_HOOK_URL", "ELECTRON_RUN_AS_NODE", "HOME", "HTTPS_PROXY", "LANG", "LC_ALL",
      "NO_PROXY", "NPM_CONFIG_LOGLEVEL", "OPENAI_API_KEY", "PATH", "TERM", "TZ",
    ]);
  });

  it("a denied name loses even against an allowing list or prefix, and the never-list beats everything", () => {
    expect(boxEnvironmentAllows("DMZ_COMMS_TOKEN")).toBe(true);
    expect(boxEnvironmentAllows("DMZ_COMMS_TOKEN", new Set(["DMZ_COMMS_TOKEN"]))).toBe(false);
    expect(boxEnvironmentAllows("ANTHROPIC_API_KEY", new Set(["ANTHROPIC_API_KEY"]))).toBe(false);
    expect(boxEnvironmentAllows("DMZ_COMPOSIO_BROKER_TOKEN")).toBe(false);
    for (const name of BOX_ENV_NEVER) expect(boxEnvironmentAllows(name), name).toBe(false);
    expect(boxEnvironmentAllows("DMZ_CLOUD_ANYTHING")).toBe(false);
    expect(boxEnvironmentAllows("DMZ_CLOUDFLARED_PATH")).toBe(false);
    expect(BOX_ENV_NAMES.has("PATH")).toBe(true);
  });

  // The CLI's session token and server address (server/headless/client.ts, scripts/mcp-server.ts): an operator may put
  // them in the server's environment, and nothing that runs in a box reads them. The engines' own DMZBOT_ keys
  // (DMZBOT_CODEX_API_KEY, DMZBOT_CHATGPT_TOKEN) still pass, and a spawn's allowEnv never lifts these two.
  it("keeps the CLI's session token and server address on the server, and the engines' DMZBOT_ keys in the box", () => {
    const kept = boxEnvironment(
      { DMZBOT_TOKEN: "dmz_sess_x", DMZBOT_URL: "http://127.0.0.1:8799", DMZBOT_CODEX_API_KEY: "k", DMZBOT_CHATGPT_TOKEN: "t" },
      new Set(), new Set(["DMZBOT_TOKEN", "DMZBOT_URL"]),
    );
    expect(Object.keys(kept).sort()).toEqual(["DMZBOT_CHATGPT_TOKEN", "DMZBOT_CODEX_API_KEY"]);
  });

  it("keeps what Antigravity's runtime is started with: its harness, its file storage switch and the browser hook", () => {
    for (const name of ["ANTIGRAVITY_HARNESS_PATH", "AGY_ACP_FORCE_FILE_STORAGE", "BROWSER", "GEMINI_HOME"]) expect(boxEnvironmentAllows(name), name).toBe(true);
  });

  it("keeps Qoder's inherited sign-in and config folders, so a boxed qodercli finds the account the server sees", () => {
    for (const name of ["QODER_CONFIG_DIR", "QODER_CLI_HOME"]) expect(boxEnvironmentAllows(name), name).toBe(true);
    expect(boxEnvironmentAllows("QODER_PERSONAL_ACCESS_TOKEN", new Set(), new Set(["QODER_PERSONAL_ACCESS_TOKEN"]))).toBe(true);
  });

  it("passes Qoder's inherited token only into a spawn that vouches for it, never into another engine's box", () => {
    expect(boxEnvironmentAllows("QODER_PERSONAL_ACCESS_TOKEN")).toBe(false);
    expect(boxEnvironment({ QODER_PERSONAL_ACCESS_TOKEN: "t", QODER_CONFIG_DIR: "/q" })).toEqual({ QODER_CONFIG_DIR: "/q" });
    expect(spawnAllowEnv({ K: "k" }, { K: "k", QODER_PERSONAL_ACCESS_TOKEN: "t", CLINE_API_KEY: "c" }, ["QODER_PERSONAL_ACCESS_TOKEN", "CLINE_API_KEY"])).toEqual(["K", "QODER_PERSONAL_ACCESS_TOKEN"]);
    expect(spawnAllowEnv({}, {}, ["QODER_PERSONAL_ACCESS_TOKEN"])).toEqual([]);
  });

  it("keeps what Antigravity's native CLI is started with: no self-update, and the SSH_CONNECTION that keeps its sign-in in the profile", () => {
    for (const name of ["AGY_CLI_DISABLE_AUTO_UPDATE", "SSH_CONNECTION"]) expect(boxEnvironmentAllows(name), name).toBe(true);
    expect(boxEnvironment({ SSH_CONNECTION: "127.0.0.1 0 127.0.0.1 0", AGY_CLI_DISABLE_AUTO_UPDATE: "1" })).toEqual({ SSH_CONNECTION: "127.0.0.1 0 127.0.0.1 0", AGY_CLI_DISABLE_AUTO_UPDATE: "1" });
    // A server started over SSH: its own session's addresses never reach a box.
    expect(boxEnvironment({ SSH_CONNECTION: "203.0.113.7 51234 10.0.0.5 22", PATH: "/usr/bin" })).toEqual({ PATH: "/usr/bin" });
  });

  it("keeps the keys one spawn vouches for, under any name, past the allow-list and the deny, never past the never-list or DMZ_", () => {
    const deny = new Set(["OPENCODE_API_KEY", "DMZ_COMPOSIO_BROKER_TOKEN"]);
    const allow = new Set(["NANO_GPT_API_KEY", "OPENCODE_API_KEY", "DMZ_CLOUD_AI_TOKEN", "DMZ_COMPOSIO_BROKER_TOKEN"]);
    const env = { NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o", DMZ_CLOUD_AI_TOKEN: "c", DMZ_COMPOSIO_BROKER_TOKEN: "b", DEEPSEEK_API_KEY: "d" };
    expect(boxEnvironment(env, deny, allow)).toEqual({ NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o" });
    expect(boxEnvironment(env, deny)).toEqual({});
  });

  it("vouches only for the names the engine instance's own environment set, with its own value", () => {
    expect(instanceEnvNames({ NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o", GONE: "g" }, { NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "server's", PATH: "/usr/bin" }))
      .toEqual(["NANO_GPT_API_KEY"]);
  });

  it("passes only the DMZ_ names a boxed process reads; an operator's own settings stay on the server", () => {
    const kept = boxEnvironment({
      DMZ_SIGNIN_SMTP_URL: "smtp://user:pass@mail.example.com", DMZ_SIGNIN_EMAILS: "a@example.com", DMZ_PHONE_SECRET_PUBLIC_KEY: "k",
      DMZ_TEST_INTERNAL_CAPABILITY_KEY: "k", DMZ_PUBLIC_URL: "https://x", DMZ_SOMETHING_NEW: "x", DMZ_EXTRA_PATH: "/opt/tools/bin",
      DMZ_MCP_TOKEN_BROWSER: "t", DMZ_GATE_CONFIG_ab12: "{}", DMZ_REMOTE_MCP_CONFIG_cd34: "{}", DMZ_HARNESS_URL: "http://127.0.0.1:8799",
    });
    expect(Object.keys(kept).sort()).toEqual(["DMZ_EXTRA_PATH", "DMZ_GATE_CONFIG_ab12", "DMZ_HARNESS_URL", "DMZ_MCP_TOKEN_BROWSER", "DMZ_REMOTE_MCP_CONFIG_cd34"]);
  });

  it("every DMZ_ name the server knows has a decision: passed to a bot's box or kept on the server", () => {
    // A name written out in full under a passed prefix (one MCP server's token) is passed with that prefix.
    const passed = (name: string) => BOX_ENV_DMZ_NAMES.has(name) || BOX_ENV_DMZ_PREFIXES.some((prefix) => name.startsWith(prefix));
    const undecided = knownDmzNames().filter((name) => !passed(name) && !SERVER_ONLY_DMZ.has(name));
    expect(undecided, "add each to BOX_ENV_DMZ_NAMES in env.ts if a bot's engine, hook or MCP proxy reads it, else to SERVER_ONLY_DMZ here").toEqual([]);
    expect([...BOX_ENV_DMZ_NAMES].filter((name) => SERVER_ONLY_DMZ.has(name))).toEqual([]);
    for (const name of SERVER_ONLY_DMZ) if (!name.endsWith("_")) expect(boxEnvironmentAllows(name), name).toBe(false);
  });

  // Codex hands its MCP servers their settings by name from its own environment, which is the box's: a setting the box
  // drops is lost to the agents server, and a bot with no computer would be offered the computer's tools.
  it("passes every setting the agents server takes", () => {
    expect(AGENTS_MCP_ENV.filter((name) => !boxEnvironmentAllows(name))).toEqual([]);
  });

  it("the test build's box key (test-box-hook.ts) never reaches a bot's box, even vouched for", () => {
    const env = { PATH: "/usr/bin", DMZ_TEST_BOT_BOX_KEY: "k".repeat(32) };
    expect(boxEnvironment(env)).toEqual({ PATH: "/usr/bin" });
    expect(boxEnvironment(env, new Set(), new Set(["DMZ_TEST_BOT_BOX_KEY"]))).toEqual({ PATH: "/usr/bin" });
  });

  it("returns a fresh object, never the caller's", () => {
    const source = { PATH: "/usr/bin" };
    const kept = boxEnvironment(source);
    kept.PATH = "/changed";
    expect(source.PATH).toBe("/usr/bin");
  });
});
