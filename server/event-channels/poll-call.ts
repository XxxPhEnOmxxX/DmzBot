// What a channel's flow says of its call to its system.
import type { FlowDocument } from "../../shared/event-channel.ts";

export const pollCallOf = (flow: FlowDocument) => (flow.nodes.find(({ poll }) => poll !== undefined)?.poll as { call: { kind: string; [option: string]: unknown } } | undefined)?.call;

/** The secret its call sends, and the one address it goes to: null when it names none. */
export function callSecretOf(flow: FlowDocument): { name: string; origin: string } | null {
  const call = pollCallOf(flow);
  return typeof call?.secret === "string" && typeof call.url === "string" ? { name: call.secret, origin: new URL(call.url).origin } : null;
}
