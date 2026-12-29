import { CAPABILITY_IDS, type CapabilityId } from "./capabilities.ts";

/** What a person can turn off for one bot (`Bot.toolsOff`), so its model is not sent those definitions on every request:
 * the capabilities but Memory, which has a switch of its own (`memoryEnabled`). Claude's own tools (`natives`) are kept
 * for a bot on another AI, and count again when it is back on Claude. It only ever takes away: the server
 * refuses the calls behind what is off (host/bot-limits.ts), and a bot with a group on is held to the same rules as before. */
export type ToolGroup = Exclude<CapabilityId, "memory">;
export const TOOL_GROUPS: readonly ToolGroup[] = CAPABILITY_IDS.filter((id): id is ToolGroup => id !== "memory");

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
export function toolsOffRefusal(): string {
  return `toolsOff must be a list of ${TOOL_GROUPS.join(", ")}`;
}

/** The capabilities DMZ_TOOLS_OFF names; an unknown name is ignored, so an older proxy never fails a turn. */
export function toolsOffFromEnv(value: string | undefined): CapabilityId[] {
  const named = (value ?? "").split(",");
  return CAPABILITY_IDS.filter((id) => named.includes(id));
}
