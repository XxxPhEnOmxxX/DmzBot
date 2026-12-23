import { CAPABILITY_IDS, type CapabilityId } from "./capabilities.ts";
import { parseToolsOff, TOOL_GROUPS, toolsOffRefusal } from "./tool-groups.ts";

export const CAPABILITY_PROFILE_IDS = ["support", "analyst", "chief"] as const;
export type CapabilityProfileId = (typeof CAPABILITY_PROFILE_IDS)[number];

export interface CapabilityProfile {
  /** How the server names it in English. */
  label: string;
  /** Only what it turns off, so what the product gains later arrives turned on. */
  off: readonly CapabilityId[];
  /** Said to the person who applies it, and changed only by them. */
  suggests?: { browser: false };
  /** The write-up of the run with a real model that this list passed. The app offers no profile without one. */
  measured?: string;
}

/** The ready-made profiles, by the role a bot plays. A profile only narrows what its bots may already do. */
export const CAPABILITY_PROFILES: Readonly<Record<CapabilityProfileId, CapabilityProfile>> = {
  support: {
    label: "Customer support", suggests: { browser: false },
    off: ["data", "pages", "automations", "skill-authoring", "setup", "credentials", "images", "voice"],
  },
  analyst: { label: "Data analyst", off: ["automations", "skill-authoring", "setup", "credentials", "images", "voice"] },
  chief: { label: "Chief", suggests: { browser: false }, off: ["data", "pages", "skill-authoring", "credentials", "images", "voice"] },
};

export function isCapabilityProfileId(value: unknown): value is CapabilityProfileId {
  return (CAPABILITY_PROFILE_IDS as readonly unknown[]).includes(value);
}

/** The one rule for what a profile may turn off, and so for what a bot may keep in spite of it (`Bot.toolsOn`): what
 * `toolsOff` takes. Memory and each MCP server go by the bot's own switches. Null when `value` is not such a list. */
export function parseProfileList(value: unknown): CapabilityId[] | null {
  return parseToolsOff(value);
}

/** Why `parseProfileList` refused `value`, sent as `field`. */
export function profileListRefusal(field: string, value: unknown): string {
  const own = Array.isArray(value) ? value.filter((id) => id === "memory" || (typeof id === "string" && id.startsWith("mcp:"))) : [];
  if (own.length) return `${own.join(", ")} can't be in ${field}: a profile leaves Memory and MCP servers to each bot's own settings`;
  return Array.isArray(value) && value.some((id) => (CAPABILITY_IDS as readonly unknown[]).includes(id) && !(TOOL_GROUPS as readonly unknown[]).includes(id))
    ? toolsOffRefusal(value) : `${field} must be a list of ${TOOL_GROUPS.join(", ")}`;
}
