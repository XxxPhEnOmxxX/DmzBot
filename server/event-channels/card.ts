// What a person reads before a channel's change happens, on a card in the chat or on the page. Phrases are translation
// keys, so both say the same in the person's language. Security: a flow's own words only fill values, never a phrase.
import { APPROVAL_CASES, type ApprovalLine, optionLabelKey } from "../../shared/event-channel.ts";
import type { ChannelLack } from "../../shared/event-channel-view.ts";
import type { Channel } from "./channels.ts";
import { type ChannelRevision, DEFAULT_PER_DAY } from "./diff.ts";
import { graphOf, optionAt } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { DEFAULT_PER_SUBJECT } from "./registry/nodes/subject.ts";
import { loosenedLimits } from "./subject-limit.ts";
import { DEFAULT_MAX_WAITING, DEFAULT_PER_MINUTE, DEFAULT_TELL_AFTER_MINUTES } from "./registry/nodes/wake.ts";
import { findEntry } from "./registry/schema.ts";
import type { ChannelRequest } from "./request-rows.ts";

export interface CardText {
  key: string;
  values?: Record<string, string | number>;
  /** Values that are translation keys themselves. */
  labels?: Record<string, string>;
}

export interface ChannelCard { title: CardText; says: CardText[]; asks: CardText[] }

type Content = Pick<ChannelRevision, "flow" | "slots" | "log">;
type Filling = ChannelRevision["slots"][string];

export interface CardNames {
  /** The bots or the team in a slot. */
  who(filling: Filling | undefined): string;
  /** Whether everyone in the workspace reads what those bots are told. */
  openToAll(filling: Filling | undefined): boolean;
}

const PREFIX = "eventChannel.card";
/** Every phrase there is, for the catalogs to be checked against. */
export const CARD_KEYS: readonly string[] = [
  ...["on", "watch", "collect", "change", "delete.channel", "delete.history"].map((name) => `${PREFIX}.title.${name}`),
  ...["wakes", "wakesBy", "later", "tells", "limits", "limitsSubject", "group", "readers", "readersAll", "watches", "collects", "address", "asksSystem", "takesTurns"].map((name) => `${PREFIX}.${name}`),
  ...channelLists.calls.filter(({ card }) => card).map(({ name }) => `${PREFIX}.calls.${name}`),
  ...APPROVAL_CASES.map((name) => `${PREFIX}.case.${name}`), `${PREFIX}.case.destination.slot`, `${PREFIX}.case.changed`, `${PREFIX}.case.perDay`, `${PREFIX}.case.log`, `${PREFIX}.case.delete.history`,
];
const text = (name: string, values?: CardText["values"], labels?: CardText["labels"]): CardText => ({ key: `${PREFIX}.${name}`, ...(values ? { values } : {}), ...(labels ? { labels } : {}) });

const isShort = (value: unknown): value is string | number => typeof value === "number" || (typeof value === "string" && value.length <= 80);

/** One phrase for each thing that needs a yes: the same on the card and on the page. */
export function approvalTexts(lines: readonly ApprovalLine[], before: Content, after: Content, names: CardNames): CardText[] {
  const was = graphOf(before.flow, channelLists).nodes, is = graphOf(after.flow, channelLists).nodes;
  return lines.map(({ case: which, node, option, name }): CardText => {
    if (which === "connect" && !node) return text("case.connect");
    if (which === "delete") return text(name === "history" ? "case.delete.history" : "case.delete");
    if (which === "personal" && name) return text("case.personal", { name });
    if (!node && option === "perDay") return text("case.perDay", { before: before.flow.perDay ?? DEFAULT_PER_DAY, after: after.flow.perDay ?? DEFAULT_PER_DAY });
    if (!node && option === "log") return text("case.log");
    if (!node && name && which === "destination") return text("case.destination.slot", { slot: name, before: names.who(before.slots[name]), after: names.who(after.slots[name]) });
    const now = node === undefined ? undefined : is.get(node) ?? was.get(node), old = node === undefined ? undefined : was.get(node);
    if (!now || !option) return text(`case.${which}`, { node: node ?? "", name: name ?? "" });
    const limit = option === "perDay" ? loosenedLimits(before.flow, after.flow).find(({ after: { by } }) => by === node) : undefined;
    const one = limit ? limit.before.perDay : old && optionAt(old.node, option), other = limit ? limit.after.perDay : optionAt(now.node, option);
    return text("case.changed", { node: now.node.id, name: name ?? "", before: isShort(one) ? one : "", after: isShort(other) ? other : "" }, { option: optionLabelKey("nodes", now.node.type, option) });
  });
}

/** `sharing`: how many other channels that ask now make this kind of call. `leftOut`: the bots not ready yet. They come in by
 * themselves once they are, so who reads the subjects counts them already. */
export function channelCard({ asks, lines }: Pick<ChannelRequest, "asks" | "lines">, channel: Pick<Channel, "flow" | "slots" | "log">, names: CardNames, { sharing, leftOut = [] }: { sharing?(kind: string): number; leftOut?: readonly ChannelLack[] } = {}): ChannelCard {
  const name = channel.flow.name;
  if ("delete" in asks) return { title: text(`title.delete.${asks.delete}`, { name }), says: [], asks: approvalTexts(lines, channel, channel, names) };
  if ("change" in asks) return { title: text("title.change", { name }), says: [], asks: approvalTexts(lines, channel, asks.change, names) };
  const { start, nodes } = graphOf(channel.flow, channelLists), minutes = optionAt(start.node, "poll.everyMinutes");
  const says: CardText[] = [typeof minutes === "number" ? text("asksSystem", { minutes }) : text("address")];
  const call = optionAt(start.node, "poll.call") as { kind: string } | undefined, shown = call && findEntry(channelLists, "calls", call.kind)?.card?.(call);
  const line = call && findEntry(channelLists, "calls", call.kind)?.atOnce !== undefined;
  if (shown) says.push(text(`calls.${call.kind}`, "address" in shown ? shown : { who: names.who(channel.slots[optionAt(start.node, "poll.as") as string]), ...shown }));
  if (line && sharing) says.push(text("takesTurns", { count: sharing(call.kind) }));
  if (asks.turnOn === "collect") return { title: text("title.collect", { name }), says: [...says, text("collects")], asks: [] };
  if (asks.turnOn === "watch") says.push(text("watches"));
  const limits: CardText[] = [];
  for (const { node, entry } of nodes.values()) {
    if (node.type === "subject") limits.push(text("limitsSubject", { perDay: (node.perDay as number | undefined) ?? DEFAULT_PER_SUBJECT }));
    if (!entry.links.wakes) continue;
    for (const { slot, value } of node.to as { slot: string; value?: string | number }[]) {
      const filling = channel.slots[slot], who = names.who(filling), out = [...new Set(leftOut.flatMap((one) => (one.slot === slot && one.bot ? [one.bot] : [])))];
      const now = filling && "bots" in filling ? names.who({ bots: filling.bots.filter((id) => !out.includes(id)) }) : who;
      says.push(value === undefined ? text("wakes", { who: now }) : text("wakesBy", { who: now, field: node.by as string, value }), ...(out.length ? [text("later", { who: names.who({ bots: out }) })] : []), names.openToAll(filling) ? text("readersAll", { who }) : text("readers", { who }));
    }
    says.push(text("tells", { fields: (node.fields as string[]).join(", ") }), text("limits", { perMinute: (node.perMinute as number | undefined) ?? DEFAULT_PER_MINUTE, perDay: channel.flow.perDay ?? DEFAULT_PER_DAY }));
    const shared = (node.to as { slot: string }[]).some(({ slot }) => { const filling = channel.slots[slot]; return filling && ("team" in filling || filling.bots.length > 1); });
    if (shared) says.push(text("group", { maxWaiting: (node.maxWaiting as number | undefined) ?? DEFAULT_MAX_WAITING, minutes: (node.tellAfterMinutes as number | undefined) ?? DEFAULT_TELL_AFTER_MINUTES }));
  }
  return { title: text(`title.${asks.turnOn}`, { name }), says: [...says, ...limits], asks: approvalTexts(lines, channel, channel, names) };
}
