import { describe, expect, it } from "vitest";
import type { StudioPlace, StudioView } from "../../../shared/studio";
import { nextKey, placeInTree, shownKey } from "./keys";
import { layoutTree } from "./layout";
import { studioFixture } from "./fixtures";
import { buildTree } from "./tree";

const [root, payables, tax, workshop, purchases] = ["company", "company/unit:payables", "company/unit:tax", "company/unit:workshop", "company/unit:purchases"];
const lia = `${payables}/person:lia`, matcher = `${payables}/bot:matcher`, night = `${payables}/unit:night`, watcher = `${night}/bot:watcher`, mechanic = `${workshop}/bot:mechanic`;
const place = (id: string, parent: string, order: number, side?: "left" | "right"): StudioPlace => ({ node: id, parent, order, ...(side && { side }) });
const places = [
  place("unit:payables", root, 0, "right"), place("unit:workshop", root, 1, "left"), place("unit:tax", root, 2, "right"), place("unit:purchases", root, 3, "left"),
  place("person:lia", "unit:payables", 0), place("bot:matcher", "unit:payables", 1), place("unit:night", "unit:payables", 2), place("bot:watcher", "unit:night", 0),
  place("bot:mechanic", "unit:workshop", 0),
];
const view: StudioView = {
  version: "1", root, places, items: [], links: [], unavailable: [],
  nodes: [root, ...places.map(({ node }) => node)].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] })),
};
const tree = buildTree(view);
const all = new Set([root, payables, workshop, night]);
const go = (from: string, key: string, opened: ReadonlySet<string> = all) => nextKey(tree, opened, from, key);

describe("nextKey", () => {
  it.each([
    ["the company to its right", root, "ArrowRight", payables],
    ["the company to its left", root, "ArrowLeft", workshop],
    ["away from the company, on the right", payables, "ArrowRight", lia],
    ["back to the company, on the right", payables, "ArrowLeft", root],
    ["away from the company, on the left", workshop, "ArrowLeft", mechanic],
    ["back to the company, on the left", workshop, "ArrowRight", root],
    ["back to a unit, on the left", mechanic, "ArrowRight", workshop],
    ["to the sibling under it", lia, "ArrowDown", matcher],
    ["to the sibling over it", matcher, "ArrowUp", lia],
    ["past one drawn on the other side", payables, "ArrowDown", tax],
    ["past one drawn on the other side, on the left", purchases, "ArrowUp", workshop],
  ])("goes %s", (_, from, key, to) => {
    expect(go(from, key)).toBe(to);
  });

  it.each([
    ["the first sibling", lia, "ArrowUp"], ["the last sibling", night, "ArrowDown"], ["the last on its side", tax, "ArrowDown"], ["the company", root, "ArrowUp"], ["the company", root, "ArrowDown"],
    ["one with nothing under it", matcher, "ArrowRight"], ["the first of all", root, "Home"], ["the last of all", mechanic, "Tab"], ["a letter", lia, "a"],
  ])("stays at %s", (_, from, key) => {
    expect(go(from, key)).toBeNull();
  });

  it("does not go into a closed branch", () => {
    expect(go(payables, "ArrowRight", new Set([root]))).toBeNull();
    expect(go(root, "ArrowRight", new Set())).toBeNull();
    expect(go(root, "ArrowLeft", new Set())).toBeNull();
  });

  it("goes to both ends of what is drawn", () => {
    expect(go(mechanic, "Home")).toBe(root);
    expect(go(root, "End")).toBe(purchases);
    expect(go(purchases, "End")).toBeNull();
    const night = buildTree({ ...view, places: places.filter(({ node }) => node === "unit:payables" || node === "unit:night" || node === "bot:watcher"), nodes: view.nodes.filter(({ id }) => [root, "unit:payables", "unit:night", "bot:watcher"].includes(id)) });
    expect(nextKey(night, all, root, "End")).toBe(watcher);
    expect(nextKey(night, new Set([root, payables]), root, "End")).toBe(`${payables}/unit:night`);
  });

  it("picks up from the nearest one drawn when its node is gone or its branch was closed", () => {
    expect(go(watcher, "ArrowDown", new Set([root, payables]))).toBe(night);
    expect(go(watcher, "ArrowDown", new Set([root]))).toBe(payables);
    expect(go(`${payables}/bot:gone`, "ArrowUp")).toBe(payables);
    expect(go("elsewhere/bot:x", "ArrowUp")).toBe(root);
    expect(go(watcher, "a", new Set([root]))).toBeNull();
    expect(go(watcher, "Home", new Set([root]))).toBe(root);
  });

  it("goes where the drawing shows, and reaches every node", () => {
    const large = buildTree(studioFixture(300)), opened = new Set(large.nodes.keys());
    const { boxes } = layoutTree(large, opened, () => ({ width: 200, height: 60 }));
    const reached = new Set([large.root]), waiting = [large.root];
    for (const from of waiting) for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
      const to = nextKey(large, opened, from, key);
      if (to === null) continue;
      const a = boxes.get(from)!, b = boxes.get(to)!;
      if (key === "ArrowUp") expect(b.y).toBeLessThan(a.y);
      if (key === "ArrowDown") expect(b.y).toBeGreaterThan(a.y);
      if (key === "ArrowLeft") expect(b.x).toBeLessThan(a.x);
      if (key === "ArrowRight") expect(b.x).toBeGreaterThan(a.x);
      if (!reached.has(to)) { reached.add(to); waiting.push(to); }
    }
    expect(reached.size).toBe(boxes.size);
  });
});

it("shownKey is the place itself while it is drawn", () => {
  expect(shownKey(tree, all, watcher)).toBe(watcher);
  expect(shownKey(tree, new Set(), watcher)).toBe(root);
});

it("placeInTree counts the tree, whatever is drawn", () => {
  expect(placeInTree(tree, root)).toEqual({ level: 1, position: 1, count: 1 });
  expect(placeInTree(tree, tax)).toEqual({ level: 2, position: 3, count: 4 });
  expect(placeInTree(tree, matcher)).toEqual({ level: 3, position: 2, count: 3 });
});
