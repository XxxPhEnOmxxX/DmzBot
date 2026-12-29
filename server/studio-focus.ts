// What the person had selected on the Studio's map when they wrote (2026-12-27-91): ids beside the words, never names in
// them. Each is resolved in the reading of who asks, at the moment of asking; what they don't see is as if it did not exist.
import { z } from "zod";

import type { StudioView } from "../shared/studio.ts";
import { clean, recordsBlock } from "./records-block.ts";

const shape = z.object({ nodes: z.array(z.string().min(1).max(300)).max(40) }).strict();

export const STUDIO_FOCUS_BAD = "studioFocus must be { nodes } with up to 40 ids of the Studio.";

export interface FocusLabel { id: string; kind: string; name: string }
type Focused = Pick<StudioView, "nodes" | "places" | "items">;

/** The ids sent, each once; null with none sent, false when malformed. */
export function focusIds(value: unknown): string[] | null | false {
  if (value === undefined || value === null) return null;
  const parsed = shape.safeParse(value);
  return parsed.success ? [...new Set(parsed.data.nodes)] : false;
}

/** What this reader sees of the ids, in the order they were chosen. */
export function focusLabels({ nodes, items }: Focused, ids: readonly string[]): FocusLabel[] {
  return ids.flatMap((id) => {
    const node = nodes.find((one) => one.id === id), item = node ? undefined : items.find((one) => one.id === id);
    return node ? [{ id, kind: node.kind, name: node.name }] : item ? [{ id, kind: item.family, name: item.name }] : [];
  });
}

/** For the model, ahead of the words; null when the reader sees none. A name is whoever gave it's word, so it is data. */
export function studioFocusBlock(view: Focused, ids: readonly string[]): string | null {
  const labels = focusLabels(view, ids);
  if (!labels.length) return null;
  const nameOf = new Map(view.nodes.map(({ id, name }) => [id, name])), holderOf = new Map(view.items.map(({ id, holder }) => [id, holder]));
  const above = (id: string) => (holderOf.has(id) ? [holderOf.get(id)!] : view.places.flatMap(({ node, parent }) => (node === id ? [parent] : [])));
  const place = (id: string) => above(id).flatMap((parent) => (nameOf.has(parent) ? [`${clean(nameOf.get(parent)!, 80)} (${parent})`] : []));
  return `${[
    'The person had this selected on the map of the structure while writing this message, so "this", "these" or "this group" most likely means it. Use the ids as they are.',
    recordsBlock("the selection on the map", labels.map(({ id, kind, name }) => `${kind} "${clean(name, 80)}", id ${id}${place(id).length ? `, in ${place(id).join(", ")}` : ""}`)),
  ].join("\n")}\n\n`;
}
