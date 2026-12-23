// What a person turned off for a bot, as the bot's prompt and the app's Settings see it.
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../shared/capabilities.ts";
import { isToolGroup, type ToolGroup } from "../shared/tool-groups.ts";

type SwitchedBot = { toolsOff?: readonly string[]; memoryEnabled?: boolean; xResearch?: boolean } | null | undefined;

/** The capabilities `bot` has off: its `toolsOff`, and Memory by its own switch. `xResearch: false` is a permission taken
 * away by whoever manages bots, not a trim, so it is not one of them. */
export function capabilitiesOff(bot: SwitchedBot): CapabilityId[] {
  return CAPABILITY_IDS.filter((id) => id === "memory" ? bot?.memoryEnabled === false : isToolGroup(id) && bot?.toolsOff?.includes(id));
}

/** The part of `off` that says something on this AI: Claude's own tools are nobody else's to lose. */
export const offOnEngine = (off: readonly CapabilityId[], driverKind: string | undefined): CapabilityId[] =>
  off.filter((id) => driverKind === "claudeAgent" || !CAPABILITIES[id].natives);

/** Whether a turn on this AI goes without the engine's own terminal and file tools. */
export const filesOff = (off: readonly CapabilityId[], driverKind: string | undefined): boolean => offOnEngine(off, driverKind).includes("files");

/** What a turn tells its driver to leave out of the engine's own tools; nothing at all when none is off. */
export function builtInsOff(off: readonly CapabilityId[], driverKind: string | undefined): { builtInsOff?: readonly string[] } {
  const names = offOnEngine(off, driverKind).flatMap((id) => CAPABILITIES[id].natives ?? []);
  return names.length ? { builtInsOff: names } : {};
}

/** What `bot` goes without in a new conversation: what is trimmed, and Research when its permission was taken away. */
export function capabilitiesWithout(bot: SwitchedBot): CapabilityId[] {
  const off = capabilitiesOff(bot);
  return bot?.xResearch === false ? CAPABILITY_IDS.filter((id) => id === "research" || off.includes(id)) : off;
}

/** The prompt part that tells a bot what is turned off for it and where that is turned back on, so it can say so instead
 * of guessing. `outside`: a conversation that came from outside, whose reader may be a customer with no settings to open, so
 * the bot says only that it can't be done there. */
export function toolsOffPart(bot: SwitchedBot, driverKind?: string, outside = false): { id: string; label: string; text: string } {
  const off = offOnEngine(capabilitiesWithout(bot), driverKind);
  const names = off.map((id) => CAPABILITIES[id].label).join(", ");
  const text = off.length === 0 ? "" : outside
    ? ` Not available here: ${names}. If asked for one, say in one line you can't do that here; never mention settings or that it is off.`
    : ` Turned off for you: ${names}. If asked, one line must say both: it is off and turns back on under Capabilities in this bot's settings${off.includes("setup") ? "" : ", or by you with app_settings"}.`;
  return { id: "tools-off", label: "Tools turned off", text };
}

/** The groups this workspace has that depend on what it has installed, and Pages. */
export function availableToolGroups(has: { data: boolean; images: boolean; email: boolean }): ToolGroup[] {
  return (["data", "pages", "images", "email"] as const).filter((group) => group === "pages" || has[group]);
}
