// Every built-in tool a bot can be shown, by the capability that leaves it out. agents-tool-groups.test.ts holds every
// catalog tool to exactly one capability or to the list here, so a new tool is placed on purpose.
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId } from "../../shared/capabilities.ts";
import { isToolGroup } from "../../shared/tool-groups.ts";

/** What no capability leaves out: reading a cut result or a skill, handing over a file, and the bot's computer, which
 * has a switch of its own. */
export const ALWAYS_ON_TOOLS: ReadonlySet<string> = new Set([
  "tool_result_read", "skill_read", "attach_file", "select_computer", "vm_exec", "reset_cloud_computer",
]);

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

/** What a call to `tool`, spelled `name`, is told when a capability in `off` left it out; undefined when none did. */
export function turnedOffRefusal(name: string, tool: string, off: readonly CapabilityId[]): string | undefined {
  const id = off.find((one) => CAPABILITIES[one].tools.includes(tool));
  return id && `${name} is turned off for you (${CAPABILITIES[id].label}). The person can turn it back on in your Settings (Access, Tools).`;
}

/** Whether the groups in `off` leave out the whole MCP server `server`. */
export function serverTurnedOff(off: readonly string[] | undefined, server: "data" | "email"): boolean {
  return (off ?? []).filter(isToolGroup).some((group) => CAPABILITIES[group].servers?.includes(server));
}
