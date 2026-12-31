import { branchTo } from "./search";
import type { StudioTree } from "./tree";

/** What a bot just changed for this person, as GET /api/studio/marks/:id answers it. */
export interface ChangeMarkRead {
  id: string;
  /** Only those the person sees. */
  nodes: string[];
  /** The turn that asked: only the marks of one are told together. */
  request?: string;
  /** The change in words, as the history says it to this person. */
  lines?: string[];
  /** By the receipt in the conversation when there is one, which then shows as undone too. */
  undo: { change?: string; threadId?: string; requestId?: string } | null;
}

export interface MarkedPlace {
  /** The node itself is what is drawn there. */
  own: boolean;
  /** How many changed nodes are in the closed branch under it. */
  inside: number;
}

/** Where on the tree each changed node is told: on itself, or on the nearest drawn above a closed branch. By key. */
export function markedPlaces(tree: StudioTree, drawn: (key: string) => boolean, nodes: Iterable<string>): Map<string, MarkedPlace> {
  const places = new Map<string, MarkedPlace>();
  const at = (key: string) => places.get(key) ?? places.set(key, { own: false, inside: 0 }).get(key)!;
  for (const id of new Set(nodes)) {
    for (const key of id === tree.nodes.get(tree.root)?.id ? [tree.root] : tree.places.get(id) ?? []) {
      if (drawn(key)) { at(key).own = true; continue; }
      const above = branchTo(tree, key).findLast(drawn);
      if (above !== undefined) at(above).inside++;
    }
  }
  return places;
}
