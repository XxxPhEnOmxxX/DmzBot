// One poll asked by a person, to see what their system answers. It is given no store: it can keep nothing, and starts from
// no place the channel is at. Security: the answer itself never leaves here, only its names and what the flow reads of it.
import { isDeepStrictEqual } from "node:util";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { ChannelQueried, ChannelSeen } from "../../shared/event-channel-view.ts";
import type { Channel } from "./channels.ts";
import { pollReading } from "./poll-diff.ts";
import { PollFailed } from "./poll-failed.ts";
import type { PollCall, PollGiven, PollRunner } from "./poll-run.ts";
import { type CursorAs, startCursor } from "./poll-since.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry } from "./registry/schema.ts";
import { sampleOf } from "./sample.ts";
import { simulateItems } from "./simulate.ts";
import { rawAt } from "./source-fields.ts";

export const MAX_TRIED_ITEMS = 20;
const DAY = 24 * 60 * 60_000;

export interface TriedContent { flow: FlowDocument; slots: Record<string, SlotFilling> }
interface AskedPoll { as?: string; call: PollCall; items: string; cursorAs?: CursorAs }

const pollOf = ({ flow }: TriedContent) => flow.nodes.find(({ poll }) => poll !== undefined)?.poll as AskedPoll | undefined;

/** Security: the whole call and whose access it uses, as a person said yes to them. A channel never turned on had no yes. */
function approved(saved: Channel, content: TriedContent): boolean {
  const was = pollOf(saved), now = pollOf(content);
  if (saved.state === "draft" || !was || !now) return false;
  return isDeepStrictEqual([was.call, was.as, saved.slots[was.as ?? ""]], [now.call, now.as, content.slots[now.as ?? ""]]);
}

function seenIn(pages: readonly unknown[], path: string): ChannelSeen {
  const lists = pages.map((page) => rawAt({ body: page, header: () => undefined }, path)).filter((list) => Array.isArray(list));
  if (!lists.length) {
    const { fields, hiddenNames, leftOut } = sampleOf(pages[0]);
    return { of: "answer", count: pages.length, fields, hiddenNames, leftOut };
  }
  const items = lists.flat(), { fields, hiddenNames, leftOut } = sampleOf(items);
  return {
    of: "items", count: items.length, hiddenNames, leftOut,
    // Each item is an entry of the list sampled, which is not the flow's to name.
    fields: fields.flatMap(({ in: [, ...inside] = [], ...field }) => (field.path === "@body" ? [] : [{ ...field, ...(inside.length ? { in: inside } : {}) }])),
  };
}

export async function tryPoll(saved: Channel, content: TriedContent, runner: PollRunner, { now, secret }: { now: number; secret: PollGiven["secret"] }): Promise<ChannelQueried> {
  const poll = pollOf(content)!, { call, items: path, cursorAs = "value" } = poll, free = approved(saved, content);
  if (!free && findEntry(channelLists, "calls", call.kind)?.mayChange?.(call)) return { is: "refused", why: "only-reads" };
  // Security: the other kinds still go by the saved channel and are not told to only read, so of a draft none is asked.
  if (!free && call.kind !== "http") return { is: "refused", why: "not-approved" };
  let seen: ChannelSeen | null = null;
  try {
    const given = { channel: saved.id, content, items: path, state: null, cursor: startCursor(cursorAs, now - DAY), secret, ...(free ? {} : { readOnly: true }) };
    const { pages } = await runner.run(call, given);
    seen = seenIn(pages, path);
    const reading = pollReading(content.flow, null);
    for (const page of pages) reading.add(page);
    const { items } = reading.done(), first = items.slice(0, MAX_TRIED_ITEMS).map(({ item }) => item);
    return { is: "read", seen, tested: simulateItems(content.flow, first, { now }), more: items.length - first.length };
  } catch (error) {
    if (error instanceof PollFailed) return { is: "failed", why: error.why, seen };
    // Security: only what kind of error it was, since its message may quote what the system sent.
    console.error(`event channels: could not finish a test query of ${saved.id} (${error instanceof Error ? error.name : "error"})`);
    return { is: "failed", why: "internal", seen };
  }
}
