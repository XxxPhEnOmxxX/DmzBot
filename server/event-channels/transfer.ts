// A channel's flow as a file, out and in. Security: the file is the flow alone. Who made the channel, its secrets and the
// bots in its slots are kept elsewhere and are never handed to what writes it.
import { FLOW_MAX_BYTES, type FlowDocument, type FlowProblem, type FormControl } from "../../shared/event-channel.ts";
import type { ChannelContent } from "../../shared/event-channel-edits.ts";
import type { ChannelFileText, ChannelFileValues, ChannelOtherFlow } from "../../shared/event-channel-view.ts";
import { NEW_CHANNEL } from "./edits.ts";
import { validateFlow } from "./format.ts";
import type { ChannelEntry, ChannelLists, Options } from "./registry/contract.ts";
import { formOf, graphOf, optionAt } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry, isRecord } from "./registry/schema.ts";

/** Shorter than this, a secret only counts as the whole of a value: "north" may well be both. */
const TELLING_LENGTH = 8;
const refuse = (problem: FlowProblem): { ok: false; problems: FlowProblem[] } => ({ ok: false, problems: [problem] });
const tooBig = refuse({ code: "too-big", message: `A flow's file has at most ${FLOW_MAX_BYTES / 1024} KB.` });

/** What of a flow goes in its file: all of it, the values its rules compare with included, so the copy decides the same. */
const carried = (flow: FlowDocument): FlowDocument => flow;

function repeats(value: unknown, secrets: readonly string[]): boolean {
  const text = JSON.stringify(value);
  return secrets.some((secret) => { const quoted = JSON.stringify(secret); return secret !== "" && text.includes(secret.length < TELLING_LENGTH ? quoted : quoted.slice(1, -1)); });
}

/** `held`: the secrets the channel keeps. A flow that repeats one is refused rather than cleaned, since it would no
 * longer be the same flow. */
export function exportFlow(flow: FlowDocument, held: readonly string[] = [], lists: ChannelLists = channelLists): { ok: true; text: string } | { ok: false; problems: FlowProblem[] } {
  const checked = validateFlow(flow, lists);
  if (!checked.ok) return checked;
  const { format, id, version, requires: _old, name, nodes, links, ...rest } = carried(flow);
  const message = "This repeats a secret the channel keeps. Take it out of the flow first.";
  const leaky = nodes.find((node) => repeats(node, held));
  if (leaky) return refuse({ code: "kept-secret", node: leaky.id, message });
  if (repeats([name, links, rest], held)) return refuse({ code: "kept-secret", message });
  const others = Object.fromEntries(Object.entries(rest).sort(([one], [other]) => (one < other ? -1 : 1)));
  const file = { format, id, version, requires: { dmzbot: checked.requires }, name, ...others, nodes, links };
  const text = [`${JSON.stringify(file, null, 2)}\n`, JSON.stringify(file)].find((one) => Buffer.byteLength(one) <= FLOW_MAX_BYTES);
  return text === undefined ? tooBig : { ok: true, text };
}

export function readFlowFile(text: string, lists: ChannelLists = channelLists): { ok: true; flow: FlowDocument } | { ok: false; problems: FlowProblem[] } {
  if (Buffer.byteLength(text) > FLOW_MAX_BYTES) return tooBig;
  let sent: unknown;
  try { sent = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { return refuse({ code: "shape", message: "This file is not JSON." }); }
  const checked = validateFlow(sent, lists);
  if (!checked.ok) return checked;
  const { requires: _file, ...flow } = checked.flow;
  return { ok: true, flow };
}

/** Every option of a flow with its control, those of an entry picked inside another included. */
function optionsOf(flow: FlowDocument): { node: string; option: string; control: FormControl; value: unknown }[] {
  const within = (entry: ChannelEntry, options: Options, node: string, at: string): ReturnType<typeof optionsOf> => formOf(channelLists, entry, options).flatMap(({ field: { name, control, list } }) => {
    const value = optionAt(options, name), option = `${at}${name}`, picked = control === "entry" && list && isRecord(value) ? findEntry(channelLists, list, value.kind) : undefined;
    return [{ node, option, control, value }, ...(picked ? within(picked, value as Options, node, `${option}.`) : [])];
  });
  return [...graphOf(flow, channelLists).nodes.values()].flatMap(({ node, entry }) => within(entry, node, node.id, ""));
}

/** Every slot a step names, in order; `value`: the one of its field that picks the slot. */
export const slotsNamed = (flow: FlowDocument): { node: string; slot: string; value?: unknown }[] => optionsOf(flow).flatMap(({ node, control, value }) =>
  (control === "slot" && typeof value === "string" ? [{ node, slot: value }] : control === "destinations" ? (value as { slot: string; value?: unknown }[]).map((one) => ({ node, slot: one.slot, value: one.value })) : []));

/** The channel with this flow in it. The slots the flow no longer names go, with who was in them. */
export function importedContent(before: ChannelContent | null, flow: FlowDocument): ChannelContent {
  const named = new Set(slotsNamed(flow).map(({ slot }) => slot));
  return { flow, slots: Object.fromEntries(Object.entries(before?.slots ?? {}).filter(([slot]) => named.has(slot))), log: before?.log ?? true, ...(before?.unit === undefined ? {} : { unit: before.unit }) };
}

/** What a bot or the server would follow word for word, whole, for a person to read before it is taken. */
export const textsOf = (flow: FlowDocument): ChannelFileText[] =>
  optionsOf(flow).flatMap(({ node, option, control, value }) => (control === "long-text" && typeof value === "string" ? [{ node, option, text: value }] : []));

/** The fields whose values the rules and the destinations write down, by step. */
export function valuesOf(flow: FlowDocument): ChannelFileValues[] {
  const { nodes, fields } = graphOf(flow, channelLists), found = new Map<string, ChannelFileValues>();
  const add = (node: string, field: unknown, value: unknown) => {
    const count = [value ?? []].flat().length, key = `${node} ${String(field)}`;
    if (typeof field !== "string" || !count) return;
    found.set(key, { node, field, count: count + (found.get(key)?.count ?? 0), personal: fields[field]?.personal === true });
  };
  for (const { node, control, value } of optionsOf(flow)) {
    if (control === "cases") for (const { when } of value as { when: { field: string; value?: unknown }[] }[]) for (const rule of when) add(node, rule.field, rule.value);
    if (control === "destinations") for (const one of value as { value?: unknown }[]) add(node, nodes.get(node)!.node.by, one.value);
  }
  return [...found.values()];
}

/** Null when the file is of the flow the channel has. One made here was never given an id, so its name tells. */
export function otherFlow(before: FlowDocument, after: FlowDocument): ChannelOtherFlow | null {
  if (before.id === after.id && (after.id !== NEW_CHANNEL.flow.id || before.name === after.name)) return null;
  return { from: { id: before.id, name: before.name }, to: { id: after.id, name: after.name } };
}

export function fileName({ id, name }: FlowDocument): string {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${plain || id}.json`;
}
