// What a channel's flow says of its call to its system.
import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Channel } from "./channels.ts";
import type { EventChannels } from "./store.ts";

export const pollCallOf = (flow: FlowDocument) => (flow.nodes.find(({ poll }) => poll !== undefined)?.poll as { call: { kind: string; [option: string]: unknown } } | undefined)?.call;

/** The secret its call sends, and the one address it goes to: null when it names none. */
export function callSecretOf(flow: FlowDocument): { name: string; origin: string } | null {
  const call = pollCallOf(flow);
  return typeof call?.secret === "string" && typeof call.url === "string" ? { name: call.secret, origin: new URL(call.url).origin } : null;
}

/** How many other channels that ask now make this kind of call. */
export const sharingWith = (channels: Pick<EventChannels, "list">, id: string) => (kind: string): number =>
  channels.list().filter((one) => one.id !== id && (one.state === "on" || one.state === "watching") && pollCallOf(one.flow)?.kind === kind).length;

/** A channel's flow and who is in its slots, saved or not. */
export type PollContent = Pick<Channel, "flow" | "slots">;

/** The one bot it asks as, or null while its slot has none, or several. */
export function pollBotOf({ flow, slots }: PollContent): string | null {
  const poll = flow.nodes.find((node) => node.poll !== undefined)?.poll as { as: string } | undefined, filling = poll && slots[poll.as];
  return filling && "bots" in filling && filling.bots.length === 1 ? filling.bots[0]! : null;
}

export interface PollMcpTool { bot: string; server: string; tool: string }

/** The tool of an MCP server it calls, and as which bot. */
export function mcpToolOf(channel: PollContent): PollMcpTool | null {
  const call = pollCallOf(channel.flow), bot = pollBotOf(channel);
  return call?.kind === "mcp" && bot !== null ? { bot, server: call.server as string, tool: call.tool as string } : null;
}
