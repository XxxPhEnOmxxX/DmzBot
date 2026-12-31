// Every built-in tool a bot can be shown, by the capability that leaves it out. agents-tool-groups.test.ts holds every
// catalog tool to exactly one capability or to the list here, so a new tool is placed on purpose.
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../../shared/capabilities.ts";
import { isToolGroup } from "../../shared/tool-groups.ts";

/** What no capability leaves out: reading a cut result or a skill, handing over a file, the bot's computer, which follows its
 * connection (COMPUTER_TOOLS), answering the entry channel that woke it, which the channel's own flow decides, the messenger conversation it answers, writing first where who manages the channel lets it, the connections of the messenger group it answers, and its own lines
 * of work, which who asks decides, and asking for what it goes without. */
export const ALWAYS_ON_TOOLS: ReadonlySet<string> = new Set([
  "tool_result_read", "skill_read", "attach_file", "select_computer", "vm_exec", "reset_cloud_computer", "channel_event",
  "lines", "line_act", "demands", "messenger", "write_first", "group_connections", "request_connection",
]);

/** The tools that work on a computer: only a bot that has one, its own or its group's, is shown them or may call them. */
export const COMPUTER_TOOLS: ReadonlySet<string> = new Set(["select_computer", "vm_exec", "reset_cloud_computer"]);

/** Every tool the agents server can list. */
export const AGENTS_TOOLS: readonly string[] = [...ALWAYS_ON_TOOLS, ...CAPABILITY_IDS.flatMap((id) => CAPABILITIES[id].tools)];

/** The agents tools the capabilities in `off` leave out. */
export function toolsOffNames(off: readonly CapabilityId[]): ReadonlySet<string> {
  return new Set(off.flatMap((id) => CAPABILITIES[id].tools));
}

/** `tools` without the ones the capabilities in `off` leave out. */
export function withoutToolsOff<T extends { name: string }>(tools: T[], off: readonly CapabilityId[]): T[] {
  const names = toolsOffNames(off);
  return names.size ? tools.filter((tool) => !names.has(tool.name)) : tools;
}

/** What the bot is told when it reaches for `what`, which `ids` left out. */
export function turnedOffText(what: string, ids: readonly CapabilityId[]): string {
  return `${what} is turned off for you (${ids.map((id) => CAPABILITIES[id].label).join(", ")}). It is turned back on under Capabilities, in this bot's settings.`;
}

/** Whether a failed call's `output` is turnedOffText's answer, as an engine may wrap or escape it. */
export function saysTurnedOff(output: string): boolean {
  return /\bis turned off for you \([^)]*\)\. It is turned back on under Capabilities, in this bot's settings\./.test(output);
}

/** What a call to `tool`, spelled `name`, is told when a capability in `off` left it out; undefined when none did. */
export function turnedOffRefusal(name: string, tool: string, off: readonly CapabilityId[]): string | undefined {
  const id = off.find((one) => CAPABILITIES[one].tools.includes(tool));
  return id && turnedOffText(name, [id]);
}

/** Whether the groups in `off` leave out the whole MCP server `server`. */
export function serverTurnedOff(off: readonly string[] | undefined, server: "data" | "email"): boolean {
  return (off ?? []).filter(isToolGroup).some((group) => CAPABILITIES[group].servers?.includes(server));
}
