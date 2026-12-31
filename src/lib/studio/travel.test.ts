import { describe, expect, it } from "vitest";
import { detailAt, type Showing } from "./detail";
import { studioFixture } from "./fixtures";
import { detailFor, scaleFor, wholeView } from "./travel";
import { brought, centred, fitScale } from "./camera";
import { around, type Box } from "./layout";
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

  it.each([30, 300, 1200] as const)("sees %i nodes at the level they are laid out for", (count) => {
    const whole = buildTree(studioFixture(count));
    for (const from of [1, 2, 3, 4] as const) {
      const { view, bounds, detail } = wholeView(whole, { ...showing, detail: from }, new Map(), undefined, size);
      expect(detailAt(view.scale, from)).toBe(detail);
      // The smallest goes over the screen by little, and is cut: see "seeing everything".
      if (count === 30) continue;
      expect(view.x + (bounds.x + bounds.width / 2) * view.scale).toBeCloseTo(500);
      expect(view.y + (bounds.y + bounds.height / 2) * view.scale).toBeCloseTo(300);
    }
  });
});

describe("seeing everything", () => {
  const whole = buildTree(studioFixture(30)), showing: Showing = { detail: 3, look: "structure", advanced: true };
  const root: Box = { x: -100, y: -20, width: 200, height: 40 };
  /** Every level laid out the same: the root and one box at each end. */
  const see = (at: { left: number; right: number; top: number; bottom: number }, on = size) => {
    const boxes = new Map([[whole.root, root], ["from", { x: at.left, y: at.top, width: 10, height: 10 }], ["to", { x: at.right - 10, y: at.bottom - 10, width: 10, height: 10 }]]);
    const bounds = around(boxes.values());
    const found = wholeView(whole, showing, new Map(), undefined, on, () => ({ layout: { boxes, edges: [], bounds } }));
    const screen = ({ x, y, width, height }: Box) => ({ left: found.view.x + x * found.view.scale, top: found.view.y + y * found.view.scale, right: found.view.x + (x + width) * found.view.scale, bottom: found.view.y + (y + height) * found.view.scale });
    return { ...found, all: screen(bounds), company: screen(root), minimap: bounds.width * found.view.scale > on.width || bounds.height * found.view.scale > on.height };
  };
  const inside = ({ left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }) => left >= 0 && top >= 0 && right <= size.width && bottom <= size.height;

  it("is the whole of it, in the middle, while that fits where bots are drawn", () => {
    const { view, bounds, detail, minimap } = see({ left: -300, right: 1100, top: -200, bottom: 200 });
    expect(detail).toBe(2);
    expect(view).toEqual(centred(bounds, size, fitScale(bounds, size)));
    expect(minimap).toBe(false);
  });

  it("stops where bots are still drawn, with the company in the middle and the ends past the edges", () => {
    const { view, detail, company, all, minimap } = see({ left: -1500, right: 1500, top: -100, bottom: 100 });
    expect([view.scale, detail, minimap]).toEqual([0.54, 2, true]);
    expect((company.left + company.right) / 2).toBeCloseTo(500);
    expect(all.right).toBeGreaterThan(size.width);
  });

  it("leaves no empty room beside a short side", () => {
    const { all, company } = see({ left: -300, right: 3000, top: -100, bottom: 100 });
    expect(all.left).toBeCloseTo(40);
    expect(inside(company)).toBe(true);
    expect(all.right).toBeGreaterThan(size.width);
  });

  it("cuts a tall tree below, not above", () => {
    const { all, company, minimap } = see({ left: -200, right: 200, top: -600, bottom: 600 });
    expect(all.top).toBeCloseTo(40);
    expect(all.bottom).toBeGreaterThan(size.height);
    expect(inside(company)).toBe(true);
    expect(minimap).toBe(true);
  });

  it("never leaves the company out, however tall the tree", () => {
    const { company } = see({ left: -200, right: 200, top: -1000, bottom: 1000 });
    expect((company.top + company.bottom) / 2).toBeCloseTo(300);
  });

  it.each([
    ["wide", { left: -1900, right: 1900, top: -100, bottom: 100 }, { left: -1950, right: 1950, top: -100, bottom: 100 }],
    ["tall", { left: -200, right: 200, top: -1050, bottom: 1050 }, { left: -200, right: 200, top: -1100, bottom: 1100 }],
  ])("cuts a %s tree that goes over the screen by little, and shows all of one that goes over by much", (_, little, much) => {
    expect(see(little).detail).toBe(2);
    const { view, bounds, detail } = see(much);
    expect(detail).toBe(1);
    expect(view).toEqual(centred(bounds, size, Math.min(0.46, fitScale(bounds, size))));
  });

  it("stays as it was on a canvas as narrow as a phone", () => {
    const { view, bounds, detail } = see({ left: -1500, right: 1500, top: -100, bottom: 100 }, { width: 360, height: 575 });
    expect(detail).toBe(1);
    expect(view).toEqual(centred(bounds, { width: 360, height: 575 }, Math.min(0.46, fitScale(bounds, { width: 360, height: 575 }))));
  });
});
