// Steps and slots by the name on the screen, for a person to read what is missing or what changes: their own are of the file.
import { entryLabelKey, type FlowDocument, type FlowNode } from "../../shared/event-channel.ts";
import type { ChannelLack, ChannelStepName } from "../../shared/event-channel-view.ts";
import { slotsNamed } from "./transfer.ts";

export function stepNameOf({ type, name }: FlowNode): ChannelStepName {
  const given = typeof name === "string" ? name.trim() : "";
  return { label: entryLabelKey("nodes", type), ...(given ? { name: given } : {}) };
}

/** Each slot by the first step that names it, with the value it is for. */
export function slotSteps(flow: FlowDocument): ReadonlyMap<string, ChannelStepName> {
  const steps = new Map<string, ChannelStepName>();
  for (const { node: id, slot, value } of slotsNamed(flow)) {
    if (!steps.has(slot)) steps.set(slot, { ...stepNameOf(flow.nodes.find((node) => node.id === id)!), ...(value === undefined ? {} : { value: String(value) }) });
  }
  return steps;
}

/** The same lacks, each with the first step that names its slot. */
export function withSteps(flow: FlowDocument, lacks: readonly ChannelLack[]): ChannelLack[] {
  if (!lacks.some(({ slot }) => slot !== undefined)) return [...lacks];
  const steps = slotSteps(flow);
  return lacks.map((lack) => { const step = lack.slot === undefined ? undefined : steps.get(lack.slot); return step ? { ...lack, step } : lack; });
}
