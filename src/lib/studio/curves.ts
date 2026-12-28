// The way a line takes between two nodes that are not one under the other (2026-12-27-86): it leaves room for the buttons
// over a node, which would cover it.
import { enlargement, type Detail } from "./detail";
import type { Box } from "./layout";
import type { Curve } from "./notes";
import type { StudioTree } from "./tree";

/** How far from the middle of the edge a line leaves and arrives, in heights of the node: at the middle are the line of
 * the tree and the button of the branch. */
const OFF = { link: 0.22, work: 0.34 } as const;
/** A bot by name alone is so low that its menu's button, and the next one's, reach over its edge: between them there is
 * this much of it, in heights from the top. */
const LOW = { link: 0.4, work: 0.68 } as const;
/** As written, in pixels, past the edge: the button of the branch, and how far out a line that goes round has to be by
 * the middle of its way, whatever the zoom. */
const PAST_BRANCH = 15, ROUND = 28;

/** Between two nodes of one side the line goes round by the outside; between the two sides, past the company. `shown` is
 * the tree at this level: a node with a branch in it has the button. */
export function curveBetween(tree: StudioTree, shown: StudioTree, from: string, to: string, boxes: ReadonlyMap<string, Box>, detail: Detail, what: keyof typeof OFF): { line: Curve; out1: number; out2: number } {
  const a = boxes.get(from)!, b = boxes.get(to)!, larger = enlargement(detail);
  const left = (key: string) => tree.nodes.get(key)!.side === "left", same = left(from) === left(to) || from === tree.root || to === tree.root;
  const outer = same ? left(from) || left(to) ? -1 : 1 : 0;
  const out1 = outer || (left(from) ? 1 : -1), out2 = outer || (left(to) ? 1 : -1);
  const low = (key: string) => detail < 3 && tree.nodes.get(key)!.kind === "bot";
  const x = (key: string, box: Box, out: number) => (out > 0 ? box.x + box.width : box.x) + (low(key) && out === (left(key) ? -1 : 1) && shown.nodes.get(key)?.children.length ? PAST_BRANCH * larger * out : 0);
  const y = (key: string, box: Box, towards: number) => box.y + box.height * (low(key) ? LOW[what] : 0.5 + OFF[what] * towards);
  const down = b.y >= a.y ? 1 : -1, x1 = x(from, a, out1), x2 = x(to, b, out2), y1 = y(from, a, down), y2 = y(to, b, -down);
  const furthest = (outer > 0 ? Math.max(x1, x2) : Math.min(x1, x2)) + (ROUND * larger + Math.abs(y2 - y1) * 0.12) * outer, across = Math.max(60, Math.abs(x2 - x1) * 0.4);
  return { line: { x1, y1, x2, y2, c1: outer ? furthest : x1 + across * out1, c2: outer ? furthest : x2 + across * out2 }, out1, out2 };
}
