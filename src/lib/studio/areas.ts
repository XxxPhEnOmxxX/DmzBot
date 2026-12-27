// The shaded area of each unit, around it and what is drawn of it (2026-12-27-86).
import { around, type Box, type StudioLayout } from "./layout";
import type { StudioTree, TreeNode } from "./tree";

/** The room a unit's area leaves around it: less for an inner one, so that it fits inside the outer one, and never enough
 * to reach the next unit (the room between siblings, in layout.ts). */
export const roomAround = ({ level }: TreeNode, { height }: Box): number => height * 0.22 * 0.7 ** (level - 2);

export function areasOf(tree: StudioTree, { boxes }: StudioLayout): { key: string; box: Box }[] {
  const inside = new Map<string, Box[]>();
  for (const [key, box] of boxes) for (let at: string | null = key; at !== null; at = tree.nodes.get(at)!.parent) {
    if (tree.nodes.get(at)!.kind === "unit") inside.set(at, [...(inside.get(at) ?? []), box]);
  }
  return [...inside].map(([key, held]) => {
    const { x, y, width, height } = around(held), room = roomAround(tree.nodes.get(key)!, boxes.get(key)!);
    return { key, box: { x: x - room, y: y - room, width: width + room * 2, height: height + room * 2 } };
  });
}

export const touches = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
