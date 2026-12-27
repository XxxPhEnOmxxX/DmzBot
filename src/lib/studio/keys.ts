// Where the keyboard goes in the tree of the Studio (2026-12-27-86): the arrows follow the drawing, which has the
// company in the middle whatever way the language reads.
import type { Side, StudioTree, TreeNode } from "./tree";

const SIDES: Readonly<Record<string, Side>> = { ArrowLeft: "left", ArrowRight: "right" };
const KEYS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

/** The place itself while it is drawn; or the nearest one over it that is, when its branch closed or it is gone. */
export function shownKey(tree: StudioTree, opened: ReadonlySet<string>, key: string): string {
  let shown = tree.root;
  while (shown !== key && opened.has(shown)) {
    const next = tree.nodes.get(shown)!.children.find((child) => key === child || key.startsWith(`${child}/`));
    if (next === undefined) break;
    shown = next;
  }
  return shown;
}

/** Null when the key is none of these, or there is nowhere to go. */
export function nextKey(tree: StudioTree, opened: ReadonlySet<string>, from: string, key: string): string | null {
  if (!KEYS.has(key)) return null;
  const childrenOf = (node: TreeNode) => (opened.has(node.key) ? node.children : []);
  const other = (to: string | undefined) => (to === undefined || to === from ? null : to);
  if (key === "Home") return other(tree.root);
  if (key === "End") {
    let last = tree.nodes.get(tree.root)!;
    for (let next = childrenOf(last).at(-1); next !== undefined; next = childrenOf(last).at(-1)) last = tree.nodes.get(next)!;
    return other(last.key);
  }
  const shown = shownKey(tree, opened, from);
  if (shown !== from) return shown;

  const node = tree.nodes.get(from)!, on = (side: Side | undefined) => (one: string) => tree.nodes.get(one)!.side === side;
  const side = SIDES[key];
  if (side) return node.side && node.side !== side ? node.parent : childrenOf(node).find(on(side)) ?? null;
  if (node.parent === null) return null;
  // Under the company, the next in the order may be drawn on the other side.
  const beside = tree.nodes.get(node.parent)!.children.filter(on(node.side));
  return beside[beside.indexOf(from) + (key === "ArrowDown" ? 1 : -1)] ?? null;
}

/** For `aria-level`, `aria-posinset` and `aria-setsize`: of the tree, since not all of it is in the page. */
export function placeInTree(tree: StudioTree, key: string): { level: number; position: number; count: number } {
  const { level, parent } = tree.nodes.get(key)!;
  const beside = parent === null ? [key] : tree.nodes.get(parent)!.children;
  return { level, position: beside.indexOf(key) + 1, count: beside.length };
}
