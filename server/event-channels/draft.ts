// A change to a channel before it is saved: what is wrong with it, what a person would confirm, and what it would do with
// an event. Neither function is given the store, the poll or the runs, so none of it is saved, sent or woken.
import type { ApprovalLine, FlowProblem } from "../../shared/event-channel.ts";
import type { ChannelContent } from "../../shared/event-channel-edits.ts";
import type { Channel } from "./channels.ts";
import { applyEdits, NEW_CHANNEL } from "./edits.ts";
import { needsCard } from "./requests.ts";
import { simulate, type Tested } from "./simulate.ts";

/** `after` is what saving writes, null with a problem. `channel` is what is saved now, or null for a new one, which
 * has nothing to confirm. */
export function checkDraft(channel: Channel | null, edits: readonly unknown[]): { problems: FlowProblem[]; lines: ApprovalLine[]; after: ChannelContent | null } {
  const edited = applyEdits(channel ?? NEW_CHANNEL, edits);
  if (!edited.ok) return { problems: edited.problems, lines: [], after: null };
  const { flow, slots, log, unit } = edited, after = { flow, slots, log, ...(unit === undefined ? {} : { unit }) };
  return { problems: [], lines: channel ? needsCard(channel, { change: after }) : [], after };
}

/** What is on a person's screen: without edits, the channel as it is saved. */
export const draftOf = (channel: Channel | null, edits: readonly unknown[]): Pick<ReturnType<typeof checkDraft>, "problems" | "after"> =>
  (channel && !edits.length ? { problems: [], after: channel } : checkDraft(channel, edits));

export function testDraft(channel: Channel | null, edits: readonly unknown[], requests: Parameters<typeof simulate>[1], { now }: { now: number }): { problems: FlowProblem[]; tested: Tested[] | null } {
  const { problems, after } = draftOf(channel, edits);
  return { problems, tested: after && simulate(after.flow, requests, { now }) };
}
