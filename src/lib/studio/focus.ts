// What stays lit around the node a person looks at (2026-12-27-86): the way to the company, its branch and whom it is
// linked to. The rest fades and stays usable.
import type { StudioLink } from "../../../shared/studio";
import type { StudioTree } from "./tree";

export interface StudioFocus {
  /** From the company to the node, in the place that was pointed at. */
  path: string[];
  lit: ReadonlySet<string>;
}

/** The keys from the company to `key`, both included. */
export function wayTo(tree: StudioTree, key: string): string[] {
  const way: string[] = [];
  for (let at: string | null = key; at !== null; at = tree.nodes.get(at)?.parent ?? null) way.unshift(at);
  return way;
}

/** `place`: which of the node's places is meant; the first when left out. */
export function focusOf(tree: StudioTree, links: readonly StudioLink[], id: string, place?: string): StudioFocus {
  const places = tree.places.get(id);
  if (!places?.length) return { path: [], lit: new Set() };
  const lit = new Set<string>();
  const branch = (key: string) => { lit.add(key); for (const child of tree.nodes.get(key)!.children) branch(child); };
  for (const key of places) { for (const above of wayTo(tree, key)) lit.add(above); branch(key); }
  for (const { from, to } of links) {
    const other = from === id ? to : to === id ? from : null;
    for (const key of (other === null ? undefined : tree.places.get(other)) ?? []) lit.add(key);
  }
  return { path: wayTo(tree, place !== undefined && places.includes(place) ? place : places[0]!), lit };
}
