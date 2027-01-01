// The environment a boxed process gets: an allow-list, never the server's whole environment. The drivers already strip
// the workspace credentials and every DMZ_CLOUD_ setting before a spawn (server/config.ts stripWorkspaceCredentialEnv);
// this is the second gate, applied at the box boundary, so a name a driver forgot never reaches a bot's shell.

/** Names a bot's engine, its tools and the proxies DmzBot starts inside the box may read. */
export const BOX_ENV_NAMES: ReadonlySet<string> = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "HOSTNAME", "PWD",
  "LANG", "LANGUAGE", "TZ", "TERM", "COLORTERM", "TMPDIR", "NO_COLOR", "FORCE_COLOR", "CI", "DEBUG",
  "NODE_ENV", "NODE_OPTIONS", "NODE_EXTRA_CA_CERTS", "NODE_USE_ENV_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy", "all_proxy",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "DISPLAY", "WAYLAND_DISPLAY",
  "AGENT_BROWSER_EXECUTABLE_PATH", "BROWSER", "BASH_MAX_TIMEOUT_MS", "ELECTRON_RUN_AS_NODE", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE",
  "GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL",
  // Antigravity's native CLI keeps each profile's Google sign-in in that profile's own file only while this is set
  // (server/drivers/antigravity-acp.ts sets a fixed value); without it, it waits on an OS keyring the box does not have.
  "SSH_CONNECTION",
  // The engines' own telemetry opt-outs, set while usage data is off.
  "QWEN_TELEMETRY_ENABLED", "QWEN_USAGE_STATISTICS_ENABLED",
]);

/** The one SSH_CONNECTION value a box may see (server/drivers/antigravity-acp.ts starts the native CLI with it). */
export const BOX_SSH_CONNECTION = "127.0.0.1 0 127.0.0.1 0";

/** DmzBot's own variables a boxed process reads: what the harness sets for a bot's engine, its hooks and the MCP
 * proxies it starts. Security: no other `DMZ_` name passes, whatever the operator set on the server (an SMTP URL, a
 * token); env.test.ts lists every `DMZ_` name the server knows, so a new one needs a decision. */
export const BOX_ENV_DMZ_NAMES: ReadonlySet<string> = new Set([
  "DMZ_HARNESS_URL", "DMZ_BOT_ID", "DMZ_THREAD_ID", "DMZ_COMMS_TOKEN", "DMZ_EXTERNAL_RUNTIME",
  "DMZ_TEAM_TOOLS", "DMZ_DMZBOT_TOOLS", "DMZ_COORDINATOR", "DMZ_ORG", "DMZ_STUDIO", "DMZ_SKILL_AUTHORING_ENABLED", "DMZ_SKILL_BURGER", "DMZ_MEMORY_ENABLED", "DMZ_SHARED_COMPUTERS_ENABLED",
  "DMZ_VOICE_NOTES", "DMZ_SPEECH", "DMZ_X_RESEARCH", "DMZ_RESEARCH", "DMZ_TEAM_PEOPLE", "DMZ_COMPUTER_SELECTION", "DMZ_ROOM", "DMZ_CHANNEL_EVENTS", "DMZ_LINES", "DMZ_MESSENGER", "DMZ_WRITE_FIRST", "DMZ_MESSENGER_GROUP", "DMZ_MESSENGER_MATTER",
  "DMZ_IMAGE_GENERATION", "DMZ_VIDEO_GENERATION", "DMZ_MEETINGS", "DMZ_APP_HOSTING", "DMZ_APP_EVENTS", "DMZ_OWN_MCP", "DMZ_TOOLS_OFF", "DMZ_ONLY_TOOLS", "DMZ_LOCAL_VM", "DMZ_NO_COMPUTER", "DMZ_TEAMMATE_SKILLS", "DMZ_AGENTS_TOOL_BRIDGE", "DMZ_AGENTS_DEFER_TOOLS", "DMZ_TOOL_LIMIT", "DMZ_TOOL_SCHEMA_PROFILE",
  "DMZ_TOOL_LIST_SHARE", "DMZ_TOOL_LIST_RECORD", "DMZ_MCP_TEXT_ONLY", "DMZ_MCP_CLOCK_DIR",
  "DMZ_MCP_CONFIG", "DMZ_MCP_RESTART", "DMZ_MCP_RESULT_BUDGET",
  "DMZ_HOOK_URL", "DMZ_HOOK_TOKEN_FILE", "DMZ_HOOK_TIMEOUT_MS", "DMZ_MCP_DOOR_URL", "DMZ_MCP_DOOR_TOKEN_FILE", "DMZ_MCP_DOOR_TIMEOUT_MS", "DMZ_MCP_DOOR_SERVER", "DMZ_PERMISSION_TOOL_SCOPE",
  "DMZ_CONNECTOR_UPSTREAM_URL", "DMZ_CONNECTOR_UPSTREAM_HEADERS", "DMZ_CONNECTOR_TOKEN", "DMZ_CONNECTOR_ALLOWED_TOOLS",
  "DMZ_CONNECTOR_SERVICE_SLUGS", "DMZ_CONNECTOR_APP_TOOLS", "DMZ_CONNECTOR_APP_TOOL_NAMES",
  "DMZ_GATE_NAME", "DMZ_GATE_UPSTREAM", "DMZ_GATE_BUDGET", "DMZ_GATE_SPILL_DIR", "DMZ_GATE_SPILL_HINT", "DMZ_GATE_TOOL_SCOPE",
  "DMZ_GATE_DIRECTORY", "DMZ_GATE_SEARCH", "DMZ_GATE_RECORD", "DMZ_GATE_APPS", "DMZ_REMOTE_MCP_SERVER", "DMZ_REMOTE_MCP_DIRECTORY", "DMZ_REMOTE_MCP_RELEASE", "DMZ_REMOTE_MCP_APPS",
  "DMZ_CONTROL_URL", "DMZ_CONTROL_TOKEN", "DMZ_COMPUTER_JOURNAL", "DMZ_CUA_ARGS", "DMZ_CUA_COMMAND", "DMZ_CUA_PLATFORM", "DMZ_HOST_FILES",
  "DMZ_PHONE_TOKEN", "DMZ_RESOURCES_PATH", "DMZ_CODEX_AUTH_SOCKET", "DMZ_CODEX_AUTH_SECRET",
  "DMZ_COPILOT_MCP_CONFIG", "DMZ_BROWSER_PROFILE", "DMZ_BOX_PROBE", "DMZ_EXTRA_PATH", "DMZ_TEST_SEALED_PATH",
]);
/** Families of the same, one variable per server or kind: a harness MCP server's token, a gated or remote server's config,
 * and a saved Skill Burger's inputs, which its shell steps read as DMZ_ARG_<NAME> (set per step, never from the server's own environment). */
export const BOX_ENV_DMZ_PREFIXES: readonly string[] = ["DMZ_MCP_TOKEN_", "DMZ_GATE_CONFIG_", "DMZ_REMOTE_MCP_CONFIG_", "DMZ_ARG_"];

/** Prefixes of the engines' own settings and keys (T0b replaces the keys with per-turn broker tokens). */
export const BOX_ENV_PREFIXES: readonly string[] = [
  "LC_", "DMZBOT_", "NPM_CONFIG_", "npm_config_",
  "ANTHROPIC_", "CLAUDE_", "CODEX_", "OPENAI_", "OPENCODE_", "OPENROUTER_", "GEMINI_", "GOOGLE_", "GROK_", "XAI_",
  "MISTRAL_", "CEREBRAS_", "GROQ_", "GREENFERENCE_", "MODELGO_", "META_", "MINIMAX_", "KIMI_", "MOONSHOT_", "CURSOR_", "FACTORY_", "CLINE_", "HERMES_",
  "QODER_", "MUSE_", "PI_", "DWEB_", "UNSLOTH_", "FAKE_CLAUDE_", "MCP_", "ANTIGRAVITY_", "AGY_",
];

/** Never, whatever the allow-list says: the control plane's settings and secrets, and the server's own placement. The
 * CLI's session token and server address (server/headless/client.ts) too: nothing in a box reads them, and one an
 * operator set on the server would otherwise pass under the engines' DMZBOT_ prefix. */
export const BOX_ENV_NEVER: ReadonlySet<string> = new Set([
  "DMZ_INSTALLATION_CREDENTIAL", "DMZ_LOOPBACK_TRUST", "DMZ_CLOUD_SECRETS_FD", "DMZ_CLOUD_CLOCK_FD",
  "DMZ_DATA_DIR", "DMZ_STATIC_DIR", "DMZ_DUCKDB_DIR", "DMZ_PORT", "DMZ_WEBHOOK_PORT",
  "DMZBOT_TOKEN", "DMZBOT_URL",
]);
export const BOX_ENV_NEVER_PREFIXES: readonly string[] = ["DMZ_CLOUD_"];

/** Inherited keys an engine prefix admits, but which belong to that one engine: they pass only into a spawn that lists
 * them in `allow` (its driver's credentialEnv), so a boxed Codex never gets Qoder's token. */
export const BOX_ENV_OWN_ENGINE_ONLY: ReadonlySet<string> = new Set(["QODER_PERSONAL_ACCESS_TOKEN"]);


/** `allow` is what one spawn vouches for: the keys the person saved for its engine, under whatever name that engine reads
 * (NANO_GPT_API_KEY, OPENCODE_API_KEY). Security: it lifts the allow-list and `deny` for that process only, and never for
 * a name of DmzBot's own (`DMZ_`) or one on the never-list. */
export function boxEnvironmentAllows(name: string, deny: ReadonlySet<string> = new Set(), allow: ReadonlySet<string> = new Set()): boolean {
  if (BOX_ENV_NEVER.has(name) || BOX_ENV_NEVER_PREFIXES.some((prefix) => name.startsWith(prefix))) return false;
  if (allow.has(name) && !name.startsWith("DMZ_")) return true;
  if (deny.has(name) || BOX_ENV_OWN_ENGINE_ONLY.has(name)) return false;
  if (name.startsWith("DMZ_")) return BOX_ENV_DMZ_NAMES.has(name) || BOX_ENV_DMZ_PREFIXES.some((prefix) => name.startsWith(prefix));
  return BOX_ENV_NAMES.has(name) || BOX_ENV_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** The box's environment: the allowed names of `env` with a value, in a fresh object. `deny` adds names (the workspace
 * credentials) that are refused even when a prefix would allow them. */
export function boxEnvironment(
  env: Record<string, string | undefined>,
  deny: ReadonlySet<string> = new Set(),
  allow: ReadonlySet<string> = new Set(),
): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || !boxEnvironmentAllows(name, deny, allow)) continue;
    // Security: only the fixed value an engine is started with passes, never the server's own SSH session (its addresses).
    if (name === "SSH_CONNECTION" && value !== BOX_SSH_CONNECTION) continue;
    kept[name] = value;
  }
  return kept;
}

/** The names of `env` that hold the value `instance` gave them: what the environment configured for one engine instance
 * (its saved keys) put in a spawn, for that spawn's `allowEnv`. */
export function instanceEnvNames(instance: Readonly<Record<string, string>>, env: Record<string, string | undefined>): string[] {
  return Object.keys(instance).filter((name) => env[name] !== undefined && env[name] === instance[name]);
}

/** One engine spawn's `allowEnv`: the instance's saved keys, and those of the driver's own keys (`credentialEnv`) that are
 * set in `env` and pass only where that engine vouches for them. */
export function spawnAllowEnv(instance: Readonly<Record<string, string>>, env: Record<string, string | undefined>, credentialEnv: readonly string[] = []): string[] {
  return [...instanceEnvNames(instance, env), ...credentialEnv.filter((name) => BOX_ENV_OWN_ENGINE_ONLY.has(name) && env[name] !== undefined)];
}
