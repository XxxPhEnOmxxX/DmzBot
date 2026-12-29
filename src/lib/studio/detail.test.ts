import { describe, expect, it } from "vitest";

import { MAX_SCALE, MIN_SCALE } from "./camera";
import { BASE_TEXT, carried, collapseAll, createDetail, detailAt, enlargement, expandAll, kindsFor, openedAt, openedForList, sizeAt, smallestScale, structureOf, treeAt, writtenSize, type Detail, type StudioLook } from "./detail";
import { studioFixture } from "./fixtures";
import { layoutTree } from "./layout";
import type { OpenedChoice } from "./opened";
import { buildTree, FAMILY, ITEM, WITHHELD, type StudioTree } from "./tree";

const DETAILS = [1, 2, 3, 4] as const;
const view = studioFixture(300), tree = buildTree(view);
const shown = (detail: Detail, look: StudioLook = "structure", advanced = true, from = tree) => treeAt(from, { detail, look, advanced });
const kinds = (one: StudioTree) => new Set([...one.nodes.values()].map(({ kind }) => kind));
const bot = [...tree.nodes.values()].find(({ kind, children }) => kind === "bot" && children.length > 1)!;
const none = new Map<string, boolean>();

describe("the level of detail", () => {
  it("follows the zoom", () => {
    expect([MIN_SCALE, 0.5, 0.6, 0.9, 1.16, 1.3, MAX_SCALE].map((scale) => DETAILS.reduce<Detail>((now) => detailAt(scale, now), 1))).toEqual([1, 1, 2, 3, 3, 4, 4]);
  });

  it.each([[2, 0.51, 0.49, 0.46], [3, 0.79, 0.77, 0.74], [4, 1.17, 1.15, 1.12]] as const)("does not waver around the edge below level %i", (detail, above, near, below) => {
    expect(detailAt(above, detail)).toBe(detail);
    expect(detailAt(near, detail)).toBe(detail);
    expect(detailAt(below, detail)).toBe(detail - 1);
    expect(detailAt(above, detail - 1 as Detail)).toBe(detail - 1);
  });

  it("crosses several levels at once", () => {
    expect(detailAt(MIN_SCALE, 4)).toBe(1);
    expect(detailAt(MAX_SCALE, 1)).toBe(4);
  });

  it.each(DETAILS)("draws the smallest text of level %i at 12 px or more at its smallest zoom", (detail) => {
    const smallest = Array.from({ length: 145 }, (_, at) => MIN_SCALE + at / 100).find((scale) => detailAt(scale, detail) === detail)!;
    expect(smallestScale(detail)).toBeLessThanOrEqual(smallest);
    expect(BASE_TEXT * enlargement(detail) * smallestScale(detail) + 1e-9).toBeGreaterThanOrEqual(12);
  });

  it("goes down a level when too much is drawn, and comes back only after a real change of zoom", () => {
    let scale = 0.9;
    const heard: Detail[] = [], moves = new Set<() => void>();
    const detail = createDetail({ get: () => ({ x: 0, y: 0, scale }), subscribe: (listener) => { moves.add(listener); return () => { moves.delete(listener); }; } });
    const stop = detail.subscribe(() => heard.push(detail.get()));
    const zoom = (to: number) => { scale = to; for (const listener of moves) listener(); return detail.get(); };
    expect(detail.get()).toBe(3);
    detail.crowded();
    expect(detail.get()).toBe(2);
    expect(heard).toEqual([2]);
    expect(zoom(0.95)).toBe(2);
    expect(zoom(1.1)).toBe(3);
    detail.crowded();
    expect(zoom(0.6)).toBe(2);
    expect(zoom(0.9)).toBe(3);
    zoom(0.3);
    detail.crowded();
    expect(detail.get()).toBe(1);
    stop();
    expect(moves.size).toBe(0);
  });
});

describe("what each level shows", () => {
  it("shows the company and its units from afar, bots and people next, resources from close", () => {
    expect(kinds(shown(1))).toEqual(new Set(["company", "unit"]));
    for (const detail of [2, 3, 4] as const) expect(kinds(shown(detail))).toEqual(new Set(["company", "unit", "bot", "person", FAMILY, ITEM, WITHHELD]));
    const unit = [...tree.nodes.values()].find(({ kind }) => kind === "unit")!;
    const families = (one: StudioTree) => one.nodes.get(unit.key)!.children.filter((key) => one.nodes.get(key)!.kind === FAMILY).length;
    expect([families(shown(2)), families(shown(3)), families(shown(4)), families(shown(2, "resources"))]).toEqual([0, 0, 1, 1]);
  });

  it("keeps resources to Advanced, and to the looks that are about them", () => {
    for (const look of ["structure", "resources", "links", "activity"] as const) {
      expect(["company", "unit", "bot", "person"].every(kindsFor(false, look))).toBe(true);
      expect([ITEM, FAMILY, WITHHELD, "robot"].some(kindsFor(false, look))).toBe(false);
      expect(kindsFor(true, look)("robot")).toBe(true);
      expect(kindsFor(true, look)(ITEM)).toBe(look === "structure" || look === "resources");
    }
    expect(kinds(shown(4, "structure", false))).toEqual(new Set(["company", "unit", "bot", "person"]));
  });

  it("leaves no place without its parent", () => {
    for (const detail of DETAILS) {
      const one = shown(detail);
      for (const node of one.nodes.values()) if (node.parent) expect(one.nodes.get(node.parent)!.children).toContain(node.key);
      for (const [id, keys] of one.places) for (const key of keys) expect(one.nodes.get(key)!.id).toBe(id);
    }
  });
});

describe("the other people", () => {
  const places = [{ node: "people:others", parent: "company" }, { node: "person:lia", parent: "people:others" }, { node: "bot:a", parent: "company" }];
  const nodes = [["company", "company"], ["people:others", "people"], ["person:lia", "person"], ["bot:a", "bot"]].map(([id, kind]) => ({ id: id!, kind: kind!, name: id!, can: [] }));
  const some = buildTree({ version: "1", root: "company", nodes, places, items: [], links: [], unavailable: [] });

  it("are there in both modes, closed until asked for", () => {
    for (const advanced of [false, true]) {
      expect(treeAt(some, { detail: 3, look: "structure", advanced }).nodes.has("company/people:others/person:lia")).toBe(true);
      expect(structureOf(some, advanced).nodes.has("company/people:others")).toBe(true);
      expect([...openedAt(some, { detail: 4, look: "structure", advanced, choice: none })]).toEqual(["company"]);
      expect([...openedForList(some, { advanced, choice: none })]).toEqual(["company"]);
      expect(openedAt(some, { detail: 3, look: "structure", advanced, choice: new Map([["company/people:others", true]]) }).has("company/people:others")).toBe(true);
    }
  });

  it("gives the words of who a bot turns to the room they need", () => {
    const [plain, resource] = [undefined, "resource"].map((role) => writtenSize({ kind: "person", role }, 3));
    expect(resource!.width).toBeGreaterThan(plain!.width);
    expect(resource!.height).toBe(plain!.height);
  });
});

describe("what is open", () => {
  const opened = (detail: Detail, look: StudioLook = "structure", choice: OpenedChoice = none) => openedAt(tree, { detail, look, advanced: true, choice });

  it("does not change with the zoom among the units", () => {
    const units = (detail: Detail) => [...opened(detail)].filter((key) => tree.nodes.get(key)!.kind !== "bot");
    for (const detail of DETAILS) expect(units(detail)).toEqual(units(3));
  });

  it("opens a bot from close, or in the look of resources, and its families never", () => {
    expect([opened(3).has(bot.key), opened(4).has(bot.key), opened(2, "resources").has(bot.key)]).toEqual([false, true, true]);
    for (const key of opened(4, "resources")) expect(tree.nodes.get(key)!.kind).not.toBe(FAMILY);
  });

  it("does not open again with the zoom what was closed by hand, until the zoom is followed", () => {
    const choice = new Map([[bot.key, false]]);
    for (const detail of [3, 4, 3, 4] as const) expect(opened(detail, "structure", choice).has(bot.key)).toBe(false);
    expect(opened(4, "resources", choice).has(bot.key)).toBe(false);
    expect(opened(4, "structure", none).has(bot.key)).toBe(true);
    expect(opened(2, "structure", new Map([[bot.key, true]])).has(bot.key)).toBe(true);
  });

  it("opens and closes everything, short of the items and of the company", () => {
    const all = opened(2, "structure", expandAll(tree)), nothing = opened(4, "resources", collapseAll(tree));
    for (const { key, kind, children } of tree.nodes.values()) expect(all.has(key), key).toBe(children.length > 0 && kind !== FAMILY);
    expect([...nothing]).toEqual(["company"]);
  });
});

describe("the point under the cursor", () => {
  const draw = (detail: Detail) => layoutTree(shown(detail), openedAt(tree, { detail, look: "structure", advanced: true, choice: none }), sizeAt(detail));
  const inside = { x: 0.3, y: 0.7 };

  it.each([[1, 2], [2, 3], [3, 4], [4, 3], [3, 2], [2, 1]] as const)("stays on the same spot of the same node from level %i to %i", (from, to) => {
    const before = draw(from), after = draw(to);
    for (const key of ["company", "company/unit:u0", "company/unit:u5"]) {
      const a = before.boxes.get(key)!, b = after.boxes.get(key)!;
      const next = carried(before, after, { x: a.x + a.width * inside.x, y: a.y + a.height * inside.y });
      expect(next.x).toBeCloseTo(b.x + b.width * inside.x, 6);
      expect(next.y).toBeCloseTo(b.y + b.height * inside.y, 6);
    }
  });

  it("falls to the unit when its bot is no longer drawn", () => {
    const before = draw(2), after = draw(1);
    const [key, box] = [...before.boxes].find(([one]) => shown(2).nodes.get(one)!.kind === "bot" && after.boxes.has(shown(2).nodes.get(one)!.parent!) && shown(2).nodes.get(one)!.level === 3)!;
    const unit = after.boxes.get(shown(2).nodes.get(key)!.parent!)!;
    const next = carried(before, after, { x: box.x + 1, y: box.y + 1 });
    expect(next.x).toBeGreaterThanOrEqual(unit.x);
    expect(next.x).toBeLessThanOrEqual(unit.x + unit.width);
    expect(next.y).toBeGreaterThanOrEqual(unit.y);
    expect(next.y).toBeLessThanOrEqual(unit.y + unit.height);
  });

  it("keeps its distance to the nearest node when it is over none", () => {
    const before = draw(2), after = draw(3), a = before.boxes.get("company")!, b = after.boxes.get("company")!;
    const next = carried(before, after, { x: 0, y: a.y - 26 });
    expect(next.y).toBeCloseTo(b.y - 26 * (b.width / a.width), 6);
    expect(carried(before, { boxes: new Map() }, { x: 5, y: 6 })).toEqual({ x: 5, y: 6 });
  });
});
