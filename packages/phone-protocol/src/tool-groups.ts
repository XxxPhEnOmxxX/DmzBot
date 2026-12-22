import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "./capabilities.ts";

/** What a person can turn off for one bot (`Bot.toolsOff`), so its model is not sent those definitions on every request:
 * the capabilities but Memory, which has a switch of its own (`memoryEnabled`), and Claude's own tools, which nothing
 * leaves out yet. A trim, not a permission: a bot with a group on is held to the same rules as before. */
export type ToolGroup = Exclude<CapabilityId, "memory" | "files" | "web" | "subagents">;
export const TOOL_GROUPS: readonly ToolGroup[] = CAPABILITY_IDS.filter((id): id is ToolGroup => id !== "memory" && !CAPABILITIES[id].natives);

/** The groups with a switch in a bot's Settings and in `bots.tools`. The others are turned off through the API. */
export const SETTINGS_TOOL_GROUPS = ["data", "pages", "images", "email"] as const satisfies readonly ToolGroup[];
export type SettingsToolGroup = (typeof SETTINGS_TOOL_GROUPS)[number];

/** About how many tokens each group's tool definitions add to every request where the workspace has the group;
 * images without generate_video, which only a saved video key mounts. */
export const TOOL_GROUP_TOKENS: Readonly<Record<SettingsToolGroup, number>> = {
  data: 1600, pages: 1500, images: 480, email: 2200,
};

/** The agents server's environment variable that carries `toolsOff`: ids joined with commas. */
export const TOOLS_OFF_ENV = "DMZ_TOOLS_OFF";

export function isToolGroup(value: unknown): value is ToolGroup {
  return (TOOL_GROUPS as readonly unknown[]).includes(value);
}

/** A sent `toolsOff`: known groups only, each once, in TOOL_GROUPS order; null when it is not a list of them. */
export function parseToolsOff(value: unknown): ToolGroup[] | null {
  if (!Array.isArray(value) || !value.every(isToolGroup)) return null;
  return TOOL_GROUPS.filter((group) => value.includes(group));
}

/** Why `parseToolsOff` refused `value`. */
export function toolsOffRefusal(value: unknown): string {
  const natives = CAPABILITY_IDS.filter((id) => CAPABILITIES[id].natives && Array.isArray(value) && value.includes(id));
  return natives.length
    ? `${natives.join(", ")} can't be turned off yet: Claude's own tools don't follow this list`
    : `toolsOff must be a list of ${TOOL_GROUPS.join(", ")}`;
}

/** The capabilities DMZ_TOOLS_OFF names; an unknown name is ignored, so an older proxy never fails a turn. */
export function toolsOffFromEnv(value: string | undefined): CapabilityId[] {
  const named = (value ?? "").split(",");
  return CAPABILITY_IDS.filter((id) => named.includes(id));
}
