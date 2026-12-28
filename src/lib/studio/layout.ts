// Where each open node of the tree goes: the company in the middle, its branches to both sides, a column for each level.
import type { Side, StudioTree, TreeNode } from "./tree";

export interface Size { width: number; height: number }
/** `gapBy`: the height its gaps go by, for a node much taller than those around it. */
export interface NodeSize extends Size { gapBy?: number }
/** `x` and `y` are the top left corner, in whole numbers, with the company's centre at 0, 0. */
export interface Box extends Size { x: number; y: number }

export interface StudioLayout {
  /** By key, each one before its own branch. */
  boxes: ReadonlyMap<string, Box>;
  edges: { from: string; to: string }[];
  bounds: Box;
}

/** The least room between two columns, for the lines to be told apart. */
const COLUMN_GAP = 72;
/** The room between two siblings, as a part of the taller one's height. A unit's also holds the shaded area around it. */
const SIBLING_GAP: Readonly<Record<string, number>> = { unit: 0.6, item: 0.2 };
const OTHER_GAP = 0.3;

export function layoutTree(tree: StudioTree, opened: ReadonlySet<string>, sizeOf: (node: TreeNode) => NodeSize): StudioLayout {
  const node = (key: string) => tree.nodes.get(key)!;
  const childrenOf = (key: string) => (opened.has(key) ? node(key).children : []);
  const sizes = new Map<string, Size>(), stacks = new Map<string, Record<Side, number>>(), gaps = new Map<string, number>();
  const columns: Record<Side, Size[]> = { left: [], right: [] };

  const measure = (key: string, depth: number) => {
    const one = node(key), size = sizeOf(one), apart = size.gapBy ?? size.height, stack = { left: 0, right: 0 }, before: Partial<Record<Side, string>> = {};
    sizes.set(key, size);
    gaps.set(key, Math.round(apart * (SIBLING_GAP[one.kind] ?? OTHER_GAP)));
    for (const side of one.side ? [one.side] : ["left", "right"] as const) {
      const column = columns[side][depth] ?? { width: 0, height: 0 };
      columns[side][depth] = { width: Math.max(column.width, size.width), height: Math.max(column.height, apart) };
    }
    for (const child of childrenOf(key)) {
      const side = node(child).side!, previous = before[side];
      measure(child, depth + 1);
      stack[side] += band(child) + (previous ? gapBetween(previous, child) : 0);
      before[side] = child;
    }
    stacks.set(key, stack);
  };
  /** The height nothing else in the column of its side may enter. */
  const band = (key: string) => Math.max(sizes.get(key)!.height, stacks.get(key)!.left, stacks.get(key)!.right);
  const gapBetween = (a: string, b: string) => Math.max(gaps.get(a)!, gaps.get(b)!);
  measure(tree.root, 0);

  const root = sizes.get(tree.root)!, half = Math.floor(root.width / 2);
  /** How far from the centre each column starts. */
  const starts = (side: Side) => {
    const found = [0];
    columns[side].forEach(({ width, height }, depth) => found.push((depth === 0 ? root.width - half : found[depth]! + width) + Math.max(COLUMN_GAP, Math.ceil(height))));
    return found;
  };
  const from: Record<Side, number[]> = { left: starts("left"), right: starts("right") };

  const boxes = new Map<string, Box>(), edges: StudioLayout["edges"] = [];
  const place = (key: string, top: number, depth: number) => {
    const size = sizes.get(key)!, stack = stacks.get(key)!, room = band(key), { side } = node(key);
    const x = !side ? 0 - half : side === "right" ? from.right[depth]! : 0 - from.left[depth]! - size.width;
    boxes.set(key, { x, y: top + Math.floor((room - size.height) / 2), width: size.width, height: size.height });
    const next = { left: top + Math.floor((room - stack.left) / 2), right: top + Math.floor((room - stack.right) / 2) }, before: Partial<Record<Side, string>> = {};
    for (const child of childrenOf(key)) {
      const on = node(child).side!, previous = before[on];
      if (previous) next[on] += gapBetween(previous, child);
      edges.push({ from: key, to: child });
      place(child, next[on], depth + 1);
      next[on] += band(child);
      before[on] = child;
    }
  };
  place(tree.root, 0 - Math.floor(band(tree.root) / 2), 0);
  return { boxes, edges, bounds: around(boxes.values()) };
}

/** The smallest box that holds them all. */
export function around(boxes: Iterable<Box>): Box {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y, width, height } of boxes) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return left > right ? { x: 0, y: 0, width: 0, height: 0 } : { x: left, y: top, width: right - left, height: bottom - top };
}
