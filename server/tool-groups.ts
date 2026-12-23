// What a person turned off for a bot, as the bot's prompt and the app's Settings see it.
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import { isToolGroup, type ToolGroup } from "../shared/tool-groups.ts";

type SwitchedBot = { toolsOff?: readonly string[]; memoryEnabled?: boolean; xResearch?: boolean } | null | undefined;

/** The capabilities `bot` has off: its `toolsOff`, and Memory by its own switch. `xResearch: false` is a permission taken
 * away by whoever manages bots, not a trim, so it is not one of them. */
export function capabilitiesOff(bot: SwitchedBot): CapabilityId[] {
  return CAPABILITY_IDS.filter((id) => id === "memory" ? bot?.memoryEnabled === false : isToolGroup(id) && bot?.toolsOff?.includes(id));
}

/** What `bot` goes without in a new conversation: what is trimmed, and Research when its permission was taken away. */
export function capabilitiesWithout(bot: SwitchedBot): CapabilityId[] {
  const off = capabilitiesOff(bot);
  return bot?.xResearch === false ? CAPABILITY_IDS.filter((id) => id === "research" || off.includes(id)) : off;
}

/** The prompt part that tells a bot what is turned off for it and where that is turned back on, so it can say so instead
 * of guessing. */
export function toolsOffPart(bot: SwitchedBot): { id: string; label: string; text: string } {
  const off = capabilitiesWithout(bot);
  const text = off.length === 0 ? "" : ` Turned off for you: ${off.map((id) => CAPABILITIES[id].label).join(", ")}. If asked for one, say in one line it is off and turns back on under Capabilities in this bot's settings${off.includes("setup") ? "" : ", or by you with app_settings"}.`;
  return { id: "tools-off", label: "Tools turned off", text };
}

/** The groups this workspace has that depend on what it has installed, and Pages. */
export function availableToolGroups(has: { data: boolean; images: boolean; email: boolean }): ToolGroup[] {
  return (["data", "pages", "images", "email"] as const).filter((group) => group === "pages" || has[group]);
}
