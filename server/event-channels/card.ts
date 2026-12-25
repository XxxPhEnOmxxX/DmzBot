// What a person reads before a channel's change happens, on a card in the chat or on the page. Phrases are translation
// keys, so both say the same in the person's language. Security: a flow's own words only fill values, never a phrase.
import { dataCleanupOn } from "../data/cleanup.ts";
import { APPROVAL_CASES, type ApprovalLine, entryLabelKey, optionLabelKey, wayLabelKey, wayRules } from "../../shared/event-channel.ts";
import type { ChannelPhrase } from "../../shared/channel-request.ts";
import type { ChannelLack, ChannelStepName } from "../../shared/event-channel-view.ts";
import type { Channel } from "./channels.ts";
import { type ChannelRevision, DEFAULT_PER_DAY, insideLimit, wakesFrom } from "./diff.ts";
import { type GraphNode, graphOf, optionAt } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { DEFAULT_PER_SUBJECT } from "./registry/nodes/subject.ts";
import { botSignals, declaredSignals, serverSignal } from "./signals.ts";
import { slotSteps, stepNameOf } from "./slot-steps.ts";
import { loosenedLimits } from "./subject-limit.ts";
import { DEFAULT_MAX_WAITING, DEFAULT_PER_MINUTE, DEFAULT_TELL_AFTER_MINUTES } from "./registry/nodes/wake.ts";
import { findEntry } from "./registry/schema.ts";
import type { ChannelRequest } from "./request-rows.ts";

export type CardText = ChannelPhrase;

export interface ChannelCard { title: CardText; says: CardText[]; asks: CardText[] }

type Content = Pick<ChannelRevision, "flow" | "slots" | "log" | "unit">;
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
  ...["wakes", "wakesBy", "later", "tells", "limits", "limitsSubject", "limitsInside", "inside", "insideQuestion", "group", "readers", "readersAll", "watches", "collects", "address", "asksSystem", "takesTurns"].map((name) => `${PREFIX}.${name}`),
  ...channelLists.calls.filter(({ card }) => card).map(({ name }) => `${PREFIX}.calls.${name}`),
  ...APPROVAL_CASES.map((name) => `${PREFIX}.case.${name}`), ...["destination.slot", "destination.way", "destination.owner", "loosen.way"].map((name) => `${PREFIX}.case.${name}`), ...["changed", "changed.name", "changed.only"].map((name) => `${PREFIX}.case.${name}`), `${PREFIX}.case.perDay`, `${PREFIX}.case.log`, `${PREFIX}.case.delete.history`, `${PREFIX}.case.delete.history.tables`,
];
const text = (name: string, values?: CardText["values"], labels?: CardText["labels"]): CardText => ({ key: `${PREFIX}.${name}`, ...(values ? { values } : {}), ...(labels ? { labels } : {}) });

const isShort = (value: unknown): value is string | number => typeof value === "number" || (typeof value === "string" && value.length <= 80);

/** A value of a phrase by the name on the screen: one the person or the event gave, else the type's, which is translated. */
const called = (value: "node" | "slot", { label, name }: ChannelStepName, given = name): Pick<CardText, "values" | "labels"> => (given === undefined ? { labels: { [value]: label } } : { values: { [value]: given } });

/** A way out as the board says it: by its rules, now or as they were, or by its fixed name. */
function wayOut(hole: string, way: string, ...steps: (GraphNode | undefined)[]): Pick<CardText, "labels" | "rules"> | null {
  for (const step of steps) {
    const ways = step?.entry.links.ways;
    if (!step || !ways) continue;
    if (!("each" in ways)) { if (ways.includes(way)) return { labels: { [hole]: wayLabelKey(step.node.type, way) } }; continue; }
    const rules = wayRules(ways, step.node, way);
    if (rules.length) return { rules: { [hole]: rules.map((rule) => ({ ...rule, is: entryLabelKey("operators", rule.is) })) } };
  }
  return null;
}

/** What events from inside do: which ones a bot may return and whom those may wake, and when a question is withdrawn. */
function insideSays({ flow, slots }: Content, names: CardNames): CardText[] {
  const types = botSignals(flow).map(({ type }) => type), quiet = serverSignal(flow, "unanswered"), graph = graphOf(flow, channelLists);
  const steps = new Set([...graph.nodes.values()].filter(({ node }) => node.type === "subject").flatMap(({ node }) => [...wakesFrom(graph, node.id)]));
  const reached = [...steps].flatMap((id) => (graph.nodes.get(id)!.node.to as { slot: string }[]).flatMap(({ slot }) => slots[slot] ?? []));
  const bots = [...new Set(reached.flatMap((one) => ("bots" in one ? one.bots : [])))], teams = reached.filter((one) => !("bots" in one));
  const who = [...(bots.length ? [names.who({ bots })] : []), ...new Set(teams.map((one) => names.who(one)))].join(", ") || names.who(undefined);
  return [...(types.length ? [text("inside", { types: types.join(", "), who })] : []), ...(quiet ? [text("insideQuestion", { minutes: quiet.options.afterMinutes as number })] : [])];
}

/** One phrase for each thing that needs a yes: the same on the card and on the page. */
export function approvalTexts(lines: readonly ApprovalLine[], before: Content, after: Content, names: CardNames): CardText[] {
  const was = graphOf(before.flow, channelLists).nodes, is = graphOf(after.flow, channelLists).nodes;
  return lines.map(({ case: which, node, option, name }): CardText => {
    if (which === "connect" && !node) return text("case.connect");
    if (which === "delete") return text(name !== "history" ? "case.delete" : dataCleanupOn() ? "case.delete.history.tables" : "case.delete.history");
    if (which === "personal" && name) return text("case.personal", { name });
    if (!node && option === "unit") {
      const owner = (side: "before" | "after", unit?: string): Pick<CardText, "values" | "labels"> => (unit === undefined ? { labels: { [side]: "eventChannels.owner.organization" } } : { values: { [side]: names.who({ unit }) } });
      const was = owner("before", before.unit), is = owner("after", after.unit);
      return text("case.destination.owner", { ...was.values, ...is.values }, { ...was.labels, ...is.labels });
    }
    if (!node && option === "perDay") return text("case.perDay", { before: before.flow.perDay ?? DEFAULT_PER_DAY, after: after.flow.perDay ?? DEFAULT_PER_DAY });
    if (!node && option === "log") return text("case.log");
    if (!node && name && which === "destination") {
      const step = slotSteps(after.flow).get(name) ?? slotSteps(before.flow).get(name), slot = step ? called("slot", step, step.value ?? step.name) : { values: { slot: name } };
      return text("case.destination.slot", { ...slot.values, before: names.who(before.slots[name]), after: names.who(after.slots[name]) }, slot.labels);
    }
    const now = node === undefined ? undefined : is.get(node) ?? was.get(node), old = node === undefined ? undefined : was.get(node);
    const step = now ? called("node", stepNameOf(now.node)) : { values: { node: node ?? "" } };
    if (!now || !option) {
      const way = name ? wayOut("way", name, now, old) : null;
      return { ...text(`case.${which}${way ? ".way" : ""}`, step.values, way?.labels ? { ...step.labels, ...way.labels } : step.labels), ...(way?.rules ? { rules: way.rules } : {}) };
    }
    const limit = option === "perDay" ? loosenedLimits(before.flow, after.flow).find(({ after: { by } }) => by === node) : undefined;
    const inside = option === "internalPerDay";
    const one = limit ? limit.before.perDay : inside ? insideLimit(before.flow, now.node.id) : old && optionAt(old.node, option), other = limit ? limit.after.perDay : inside ? insideLimit(after.flow, now.node.id) : optionAt(now.node, option);
    const labels = { ...step.labels, option: optionLabelKey("nodes", now.node.type, option) };
    const ways = now.entry.links.ways;
    if (name && ways && "each" in ways && ways.each === option) {
      const way = wayOut("name", name, now, old);
      return { ...text(way ? "case.changed.name" : "case.changed.only", step.values, labels), ...way };
    }
    // Only what changes inside a list has a name, and a list has no before and after to show.
    if (name) return text("case.changed.name", { ...step.values, name: which === "destination" && Array.isArray(other) && other.some((to) => to.slot === name && to.value === undefined) ? names.who(after.slots[name]) : name }, labels);
    if (!isShort(one) && !isShort(other)) return text("case.changed.only", step.values, labels);
    return text("case.changed", { ...step.values, before: isShort(one) ? one : "–", after: isShort(other) ? other : "–" }, labels);
  });
}

/** `sharing`: how many other channels that ask now make this kind of call. `leftOut`: the bots not ready yet. They come in by
 * themselves once they are, so who reads the subjects counts them already. */
export function channelCard({ asks, lines }: Pick<ChannelRequest, "asks" | "lines">, channel: Pick<Channel, "flow" | "slots" | "log">, names: CardNames, { sharing, leftOut = [] }: { sharing?(kind: string): number; leftOut?: readonly ChannelLack[] } = {}): ChannelCard {
  const name = channel.flow.name;
  if ("delete" in asks) return { title: text(`title.delete.${asks.delete}`, { name }), says: [], asks: approvalTexts(lines, channel, channel, names) };
  if ("change" in asks) return { title: text("title.change", { name }), says: insideSays(asks.change, names), asks: approvalTexts(lines, channel, asks.change, names) };
  const { start, nodes } = graphOf(channel.flow, channelLists), minutes = optionAt(start.node, "poll.everyMinutes");
  const says: CardText[] = [typeof minutes === "number" ? text("asksSystem", { minutes }) : text("address")];
  const call = optionAt(start.node, "poll.call") as { kind: string } | undefined, shown = call && findEntry(channelLists, "calls", call.kind)?.card?.(call);
  const line = call && findEntry(channelLists, "calls", call.kind)?.atOnce !== undefined;
  if (shown) says.push(text(`calls.${call.kind}`, "address" in shown ? shown : { who: names.who(channel.slots[optionAt(start.node, "poll.as") as string]), ...shown }));
  if (line && sharing) says.push(text("takesTurns", { count: sharing(call.kind) }));
  if (asks.turnOn === "collect") return { title: text("title.collect", { name }), says: [...says, text("collects")], asks: [] };
  if (asks.turnOn === "watch") says.push(text("watches"));
  const limits: CardText[] = [], inside = declaredSignals(start.node).length > 0;
  for (const { node, entry } of nodes.values()) {
    if (node.type === "subject") limits.push(text("limitsSubject", { perDay: (node.perDay as number | undefined) ?? DEFAULT_PER_SUBJECT }), ...(inside ? [text("limitsInside", { perDay: insideLimit(channel.flow, node.id)! })] : []));
    if (!entry.links.wakes) continue;
    for (const { slot, value } of node.to as { slot: string; value?: string | number }[]) {
      const filling = channel.slots[slot], who = names.who(filling), out = [...new Set(leftOut.flatMap((one) => (one.slot === slot && one.bot ? [one.bot] : [])))];
      const now = filling && "bots" in filling ? names.who({ bots: filling.bots.filter((id) => !out.includes(id)) }) : who;
      says.push(value === undefined ? text("wakes", { who: now }) : text("wakesBy", { who: now, field: node.by as string, value }), ...(out.length ? [text("later", { who: names.who({ bots: out }) })] : []), names.openToAll(filling) ? text("readersAll", { who }) : text("readers", { who }));
    }
    says.push(text("tells", { fields: (node.fields as string[]).join(", ") }), text("limits", { perMinute: (node.perMinute as number | undefined) ?? DEFAULT_PER_MINUTE, perDay: channel.flow.perDay ?? DEFAULT_PER_DAY }));
    const shared = (node.to as { slot: string }[]).some(({ slot }) => { const filling = channel.slots[slot]; return filling && (!("bots" in filling) || filling.bots.length > 1); });
    if (shared) says.push(text("group", { maxWaiting: (node.maxWaiting as number | undefined) ?? DEFAULT_MAX_WAITING, minutes: (node.tellAfterMinutes as number | undefined) ?? DEFAULT_TELL_AFTER_MINUTES }));
  }
  return { title: text(`title.${asks.turnOn}`, { name }), says: [...says, ...insideSays(channel, names), ...limits], asks: approvalTexts(lines, channel, channel, names) };
}
