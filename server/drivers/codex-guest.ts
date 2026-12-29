import { statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { codexSkillRoots } from "../imported-skills.ts";
import { deniedNativeSkills } from "../native-skill-choices.ts";
import type { SendTurnInput } from "../contracts.ts";
import { shellOff } from "./shell-off.ts";

const plainRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

/** Shell, unified exec and image reads off (codex-cli 0.159.0 `features`). */
const SHELL_OFF = ["-c", "features.shell_tool=false", "-c", "features.unified_exec=false", "-c", "features.view_image=false"] as const;
/** The provider's own search. What a command reaches is the shell's. */
const WEB_OFF = ["-c", 'web_search="disabled"'] as const;
/** A guest-driven turn's app-server. */
export const GUEST_CONFINED_CODEX_ARGS = [...SHELL_OFF, ...WEB_OFF] as const;

/** A turn that runs no command and touches no file: confined, or its bot goes without the terminal. The second is only
 * that: it keeps the turn's level and where its tools may write. */
export const withoutShell = (turn: Pick<SendTurnInput, "guestConfined" | "linkLimited" | "builtInsOff">): boolean =>
  shellOff(turn) || turn.builtInsOff?.includes("files") === true;

export function codexShellDisabled(config: unknown): boolean {
  const features = plainRecord(plainRecord(config)?.features);
  return features?.shell_tool === false && features?.unified_exec === false && features?.view_image === false;
}

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/** `-c skills.config=[…]` selecting each SKILL.md this bot switched off by absolute path: a `name` selector would also
 * match the same-named skills linked into the turn's `.agents/skills`. codex-cli (0.163.0–0.167.0) keeps
 * `[[skills.config]]` from config.toml in effect alongside it and reads the list once per turn. */
export function codexDisabledNativeSkillArgs(botId: string | undefined, env: Record<string, string | undefined>): string[] {
  if (!botId) return [];
  const denied = deniedNativeSkills(botId);
  const inRoots = codexSkillRoots(env.HOME ?? homedir(), env.CODEX_HOME).flatMap((root) => denied.names.map((name) => join(root, name, "SKILL.md")));
  const files = [...new Set([...inRoots, ...denied.origins])].filter(isFile);
  if (!files.length) return [];
  const tables = files.map((file) => `{path=${JSON.stringify(file)},enabled=false}`).join(",");
  return ["-c", `skills.config=[${tables}]`];
}

/** Codex's own `image_gen` tool (feature `image_generation`, stable and on by default in codex-cli 0.146.0 and 0.167.0). */
export const CODEX_IMAGE_TOOL_OFF = ["-c", "features.image_generation=false"] as const;

/** Codex's own helpers. A bot's switch for them says nothing on Codex (capabilities.ts), so only a turn that must have none asks. */
const HELPERS_OFF = ["-c", "features.multi_agent=false"] as const;

/** Guest or link confinement, what the bot goes without, the engine's own picture tool and per-bot native skill disables for one Codex turn. */
export function codexTurnConfigArgs(turn: Pick<SendTurnInput, "guestConfined" | "linkLimited" | "builtInsOff" | "botId" | "noEngineImages">, env: Record<string, string | undefined>): string[] {
  return [
    ...(withoutShell(turn) ? SHELL_OFF : []),
    ...(shellOff(turn) || turn.builtInsOff?.includes("web") ? WEB_OFF : []),
    ...(turn.builtInsOff?.includes("subagents") ? HELPERS_OFF : []),
    ...(turn.noEngineImages ? CODEX_IMAGE_TOOL_OFF : []),
    ...codexDisabledNativeSkillArgs(turn.botId, env),
  ];
}
