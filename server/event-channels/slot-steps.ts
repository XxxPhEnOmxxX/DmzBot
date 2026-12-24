// The step each slot is of, for a person to read what is missing by the name on the screen: a slot's own is of the file.
import { entryLabelKey, type FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelLack, ChannelStepName } from "../../shared/event-channel-view.ts";
import { slotsNamed } from "./transfer.ts";

/** The same lacks, each with the first step that names its slot. */
export function withSteps(flow: FlowDocument, lacks: readonly ChannelLack[]): ChannelLack[] {
  if (!lacks.some(({ slot }) => slot !== undefined)) return [...lacks];
  const steps = new Map<string, ChannelStepName>();
  for (const { node: id, slot, value } of slotsNamed(flow)) {
    if (steps.has(slot)) continue;
    const { type, name } = flow.nodes.find((node) => node.id === id)!, given = typeof name === "string" ? name.trim() : "";
    steps.set(slot, { label: entryLabelKey("nodes", type), ...(given ? { name: given } : {}), ...(value === undefined ? {} : { value: String(value) }) });
  }
  return lacks.map((lack) => { const step = lack.slot === undefined ? undefined : steps.get(lack.slot); return step ? { ...lack, step } : lack; });
}
