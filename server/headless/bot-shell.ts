// Inside a bot's own shell the CLI acts as that bot, so a refusal there does not send it to make the person's token.

/** What DmzBot's server puts in the environment of the engines it starts, and so of every bot's shell: the run tag
 * spawnCli gives each engine (engine-records.ts), and a turn's
 * per-turn capability. A person's terminal has none of them. */
const TURN_VARIABLES = ["DMZ_ENGINE_TAG", "DMZ_COMMS_TOKEN", "DMZ_HOOK_TOKEN_FILE", "DMZ_HOOK_URL", "DMZ_MCP_DOOR_URL", "DMZ_MCP_DOOR_TOKEN_FILE", "DMZ_HARNESS_URL", "DMZ_BOT_ID"] as const;

export function inBotShell(env: NodeJS.ProcessEnv): boolean {
  return TURN_VARIABLES.some((name) => Boolean(env[name]?.trim()));
}

export const BOT_SHELL_HINT = "run this in your own terminal, or ask the person to do it";
