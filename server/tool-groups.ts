// What a person turned off for a bot, as the bot's prompt and the app's Settings see it.
import { CAPABILITIES, CAPABILITY_IDS, leavesOut, type CapabilityId } from "../shared/capabilities.ts";
import type { ConnectionId } from "../shared/connections.ts";
import { isToolGroup, type ToolGroup } from "../shared/tool-groups.ts";
import type { SendTurnInput } from "./contracts.ts";

type SwitchedBot = { toolsOff?: readonly string[]; notConnected?: readonly ConnectionId[]; memoryEnabled?: boolean; xResearch?: boolean } | null | undefined;

/** The capabilities `bot` has off: its `toolsOff`, and Memory by its own switch. `xResearch: false` is a permission taken
 * away by whoever manages bots, with a refusal of its own, so it is not one of them. */
export function capabilitiesOff(bot: SwitchedBot): CapabilityId[] {
  return CAPABILITY_IDS.filter((id) => id === "memory" ? bot?.memoryEnabled === false : isToolGroup(id) && bot?.toolsOff?.includes(id));
}

/** The part of `off` that says something on this AI: it loses no tool of its own that it cannot leave out. */
export const offOnEngine = (off: readonly CapabilityId[], driverKind: string | undefined): CapabilityId[] =>
  off.filter((id) => leavesOut(driverKind, id));

/** Whether a turn on this AI goes without the engine's own terminal and file tools. */
export const filesOff = (off: readonly CapabilityId[], driverKind: string | undefined): boolean => offOnEngine(off, driverKind).includes("files");

/** What a turn tells its driver to leave out of the engine's own tools; nothing at all when none is off. */
export function builtInsOff(off: readonly CapabilityId[], driverKind: string | undefined): Pick<SendTurnInput, "builtInsOff"> {
  const ids = offOnEngine(off, driverKind).filter((id) => CAPABILITIES[id].natives);
  return ids.length ? { builtInsOff: ids } : {};
}

/** What `bot` goes without in a new conversation: what is trimmed, and Research when its permission was taken away. */
export function capabilitiesWithout(bot: SwitchedBot): CapabilityId[] {
  const off = capabilitiesOff(bot);
  return bot?.xResearch === false ? CAPABILITY_IDS.filter((id) => id === "research" || off.includes(id)) : off;
}

const NOT_A_CAPABILITY: Readonly<Partial<Record<ConnectionId, string>>> = { browser: "Built-in browser", computer: "A computer of its own", "dmzbot-docs": "DmzBot Docs skill", "social-posts": "Social Post Previews skill" };
const labelOf = (id: ConnectionId | CapabilityId): string => NOT_A_CAPABILITY[id as ConnectionId] ?? CAPABILITIES[id as CapabilityId].label;

/** How one is named where the bot is to ask for it: "the app" means nothing to a bot that was told of none. */
const ASKED_AS: Readonly<Partial<Record<ConnectionId, string>>> = { setup: "This DmzBot app's settings (theme, language) and team setup" };
const askedAs = (id: ConnectionId): string => `${ASKED_AS[id] ?? labelOf(id)} (${id})`;

/** The prompt part that tells a bot what it goes without, so it can say so instead of guessing: what nobody connected, which
 * it may ask for, and what someone turned off, with where that is turned back on. `outside`: a conversation that came from
 * outside, whose reader may be a customer with no settings to open, so the bot says only that it can't be done there, and
 * keeps the request for who answers for it without saying so. */
export function toolsOffPart(bot: SwitchedBot, driverKind?: string, outside = false): { id: string; label: string; text: string } {
  const missing = (bot?.notConnected ?? []).filter((id) => !(id === "research" && bot?.xResearch === false) && (NOT_A_CAPABILITY[id] !== undefined || leavesOut(driverKind, id as CapabilityId)));
  const off = offOnEngine(capabilitiesWithout(bot), driverKind).filter((id) => !(missing as readonly string[]).includes(id));
  const names = off.map(labelOf).join(", ");
  if (outside) {
    const all = [...off.map(labelOf), ...missing.map((id) => `${labelOf(id)} (${id})`)].join(", ");
    // One sentence, in the order to act: told apart, the refusal was said and the request forgotten.
    const order = missing.length ? "If asked for one or the work needs it, first call request_connection once with its id, if it has one, then" : "If asked for one,";
    const hide = missing.length ? "never mention settings, that it is off or that you asked" : "never mention settings or that it is off";
    return part(all && ` Not available here: ${all}. ${order} say in one line you can't do that here; ${hide}.`);
  }
  const asks = missing.length ? ` Not connected to you: ${missing.map(askedAs).join(", ")}. When the work needs one, ask for it once with request_connection and go on without it.` : "";
  const turned = off.length ? ` Turned off for you: ${names}. If asked, one line must say both: it is off and turns back on under Capabilities in this bot's settings${off.includes("setup") || (missing as readonly string[]).includes("setup") ? "" : ", or by you with app_settings"}.` : "";
  return part(asks + turned);
}
const part = (text: string) => ({ id: "tools-off", label: "Tools turned off", text });

/** The groups this workspace has that depend on what it has installed, and Pages. */
export function availableToolGroups(has: { data: boolean; images: boolean; email: boolean }): ToolGroup[] {
  return (["data", "pages", "images", "email"] as const).filter((group) => group === "pages" || has[group]);
}
