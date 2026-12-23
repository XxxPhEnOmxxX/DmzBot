// What a person turned off for a bot, as the bot's prompt and the app's Settings see it.
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import { isToolGroup, SETTINGS_TOOL_GROUPS, type SettingsToolGroup } from "../shared/tool-groups.ts";

type SwitchedBot = { toolsOff?: readonly string[]; memoryEnabled?: boolean } | null | undefined;

/** The capabilities `bot` has off: its `toolsOff`, and Memory by its own switch. `xResearch: false` is a permission taken
 * away by whoever manages bots, not a trim, so it is not one of them. */
export function capabilitiesOff(bot: SwitchedBot): CapabilityId[] {
  return CAPABILITY_IDS.filter((id) => id === "memory" ? bot?.memoryEnabled === false : isToolGroup(id) && bot?.toolsOff?.includes(id));
}

/** The prompt part that tells a bot what is turned off for it, so it can say so instead of guessing. It names no screen:
 * most capabilities have no switch on one yet. */
export function toolsOffPart(bot: SwitchedBot): { id: string; label: string; text: string } {
  const off = capabilitiesOff(bot);
  const text = off.length === 0 ? "" : ` Turned off for you: ${off.map((id) => CAPABILITIES[id].label).join(", ")}. If asked for what they do, say in one line that it is turned off for you and that whoever manages this bot can turn it back on.`;
  return { id: "tools-off", label: "Tools turned off", text };
}

/** The groups this workspace has, the ones its bots' Settings offer to turn off. */
export function availableToolGroups(has: { data: boolean; images: boolean; email: boolean }): SettingsToolGroup[] {
  return SETTINGS_TOOL_GROUPS.filter((group) => group === "pages" || has[group]);
}
