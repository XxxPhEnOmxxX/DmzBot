import { describe, expect, it } from "vitest";

import { studioFixture } from "./fixtures";
import { layoutTree, type Box, type Size, type StudioLayout } from "./layout";
import { buildTree, type StudioTree, type TreeNode } from "./tree";

const SIZES: Record<string, Size> = { company: { width: 220, height: 66 }, unit: { width: 212, height: 60 }, bot: { width: 232, height: 76 }, person: { width: 208, height: 42 }, family: { width: 172, height: 34 }, item: { width: 232, height: 40 }, withheld: { width: 232, height: 40 } };
const sizeOf = ({ kind }: TreeNode): Size => SIZES[kind]!;
const everything = (tree: StudioTree) => new Set(tree.nodes.keys());
/** Pairs that touch, by a sweep: comparing thousands of boxes two by two would take longer than the layout. */
function overlaps({ boxes }: StudioLayout): string[] {
  const found: string[] = [], list = [...boxes].sort((a, b) => a[1].y - b[1].y);
  list.forEach(([a, one], at) => {
    for (let next = at + 1; next < list.length && list[next]![1].y < one.y + one.height; next++) {
      const [b, other] = list[next]!;
      if (one.x < other.x + other.width && other.x < one.x + one.width) found.push(`${a} ${b}`);
    }
  });
  return found;
}
const middle = ({ y, height }: Box) => y + height / 2;

describe("the layout of the Studio", () => {
  it.each([30, 300, 1200] as const)("puts no box over another with %i nodes and everything open", (size) => {
    const tree = buildTree(studioFixture(size)), layout = layoutTree(tree, everything(tree), sizeOf);
    expect(layout.boxes.size).toBe(tree.nodes.size);
    expect(overlaps(layout)).toEqual([]);
  });

  it("keeps boxes apart when their sizes differ one by one", () => {
    const tree = buildTree(studioFixture(300));
    const uneven = ({ key }: TreeNode) => ({ width: 60 + (key.length * 37) % 300, height: 20 + (key.length * 53) % 190 });
    expect(overlaps(layoutTree(tree, everything(tree), uneven))).toEqual([]);
  });

  it("draws a branch away from the company, on its side", () => {
    const tree = buildTree(studioFixture(30)), { boxes } = layoutTree(tree, everything(tree), sizeOf);
    const sides = new Set<string>();
    for (const [key, box] of boxes) {
      const { parent, side } = tree.nodes.get(key)!;
      if (!parent) continue;
      const from = boxes.get(parent)!;
      sides.add(side!);
      if (side === "right") expect(box.x, key).toBeGreaterThan(from.x + from.width);
      else expect(box.x + box.width, key).toBeLessThan(from.x);
    }
    expect([...sides].sort()).toEqual(["left", "right"]);
  });

  it("centres the company, and a parent on its children", () => {
    const tree = buildTree(studioFixture(30)), { boxes } = layoutTree(tree, everything(tree), sizeOf);
    expect(boxes.get("company")).toEqual({ x: -110, y: -33, width: 220, height: 66 });
    const bot = [...tree.nodes.values()].find(({ kind, children }) => kind === "bot" && children.length > 1)!;
    const first = boxes.get(bot.children[0]!)!, last = [...boxes].filter(([key]) => key.startsWith(`${bot.key}/`)).map(([, box]) => box.y + box.height).reduce((a, b) => Math.max(a, b));
    expect(middle(boxes.get(bot.key)!)).toBeGreaterThan(first.y);
    expect(middle(boxes.get(bot.key)!)).toBeLessThan(last);
  });

  it("keeps siblings in the order of the tree, top to bottom", () => {
    const tree = buildTree(studioFixture(300)), { boxes } = layoutTree(tree, everything(tree), sizeOf);
    for (const { children } of tree.nodes.values()) for (const side of ["left", "right"]) {
      const tops = children.filter((key) => tree.nodes.get(key)!.side === side).map((key) => boxes.get(key)!.y);
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
    }
  });

  it("leaves out what is inside a closed branch, and ignores an open one inside it", () => {
    const tree = buildTree(studioFixture(30)), unit = [...tree.nodes.values()].find(({ kind, children }) => kind === "unit" && children.length > 0)!;
    const { boxes, edges } = layoutTree(tree, new Set(["company", ...unit.children]), sizeOf);
    expect([...boxes.keys()]).toEqual(["company", ...tree.nodes.get("company")!.children]);
    expect(edges).toEqual(tree.nodes.get("company")!.children.map((to) => ({ from: "company", to })));
  });

  it("bounds everything it drew", () => {
    const tree = buildTree(studioFixture(300)), { boxes, bounds } = layoutTree(tree, everything(tree), sizeOf);
    const all = [...boxes.values()];
    expect(bounds.x).toBe(Math.min(...all.map(({ x }) => x)));
    expect(bounds.y).toBe(Math.min(...all.map(({ y }) => y)));
    expect(bounds.x + bounds.width).toBe(Math.max(...all.map(({ x, width }) => x + width)));
    expect(bounds.y + bounds.height).toBe(Math.max(...all.map(({ y, height }) => y + height)));
  });

  it("gives the same places for the same input, in whole numbers", () => {
    const draw = () => { const tree = buildTree(studioFixture(300)); return layoutTree(tree, everything(tree), sizeOf); };
    const one = draw();
    expect([...one.boxes]).toEqual([...draw().boxes]);
    for (const box of one.boxes.values()) for (const value of Object.values(box)) expect(Number.isInteger(value)).toBe(true);
  });
});
