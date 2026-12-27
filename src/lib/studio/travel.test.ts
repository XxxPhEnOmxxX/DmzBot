import { describe, expect, it } from "vitest";
import { detailAt, type Showing } from "./detail";
import { studioFixture } from "./fixtures";
import { detailFor, scaleFor, wholeView } from "./travel";
import { brought } from "./camera";
import { buildTree } from "./tree";

const size = { width: 1000, height: 600 };

describe("brought", () => {
  const view = { x: 0, y: 0, scale: 0.5 };
  it("leaves the view alone while the box is in it", () => {
    expect(brought(view, { x: 200, y: 200, width: 400, height: 100 }, size)).toBe(view);
  });
  it.each([["right", { x: 3000, y: 200 }], ["left", { x: -3000, y: 200 }], ["bottom", { x: 200, y: 3000 }], ["top", { x: 200, y: -3000 }]])("moves no more than it takes to bring one in from the %s", (_, at) => {
    const box = { ...at, width: 400, height: 100 }, next = brought(view, box, size);
    const left = next.x + box.x * next.scale, top = next.y + box.y * next.scale;
    expect(next.scale).toBe(0.5);
    expect(left).toBeGreaterThan(0);
    expect(left + 200).toBeLessThan(1000);
    expect(top).toBeGreaterThan(0);
    expect(top + 50).toBeLessThan(600);
    expect(Math.min(left, 1000 - left - 200, top, 600 - top - 50)).toBeLessThan(40);
  });
  it("shows the start of one that does not fit", () => {
    expect(brought(view, { x: 5000, y: 0, width: 4000, height: 40 }, size).x).toBeCloseTo(24 - 2500);
  });
});

describe("where to look from", () => {
  const tree = buildTree(studioFixture(300)), showing: Showing = { detail: 1, look: "structure", advanced: true };
  const of = (kind: string) => [...tree.nodes.values()].find((node) => node.kind === kind)!.key;

  it("comes close enough for the place to be read, and no closer", () => {
    expect(detailFor(tree, of("unit"), showing)).toBe(1);
    expect(detailFor(tree, of("bot"), showing)).toBe(3);
    expect(detailFor(tree, of("bot"), { ...showing, detail: 4 })).toBe(4);
    const unitItem = [...tree.nodes.values()].find(({ kind, parent }) => kind === "item" && tree.nodes.get(tree.nodes.get(parent!)!.parent!)!.kind === "unit")!;
    expect(detailFor(tree, unitItem.key, showing)).toBe(4);
    for (const from of [1, 2, 3, 4] as const) for (const to of [2, 3, 4] as const) expect(detailAt(scaleFor(to), from)).toBe(to);
  });

  it.each([30, 300, 1200] as const)("sees all of %i nodes at the level they are laid out for", (count) => {
    const whole = buildTree(studioFixture(count));
    for (const from of [1, 2, 3, 4] as const) {
      const { view, bounds, detail } = wholeView(whole, { ...showing, detail: from }, new Map(), undefined, size);
      expect(detailAt(view.scale, from)).toBe(detail);
      expect(view.x + (bounds.x + bounds.width / 2) * view.scale).toBeCloseTo(500);
      expect(view.y + (bounds.y + bounds.height / 2) * view.scale).toBeCloseTo(300);
      if (count === 30) expect(bounds.height * view.scale).toBeLessThanOrEqual(600);
    }
  });
});
