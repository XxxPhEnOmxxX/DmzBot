import { describe, expect, it } from "vitest";

import type { StudioItem, StudioView } from "../../../../shared/studio";
import { studioFixture } from "../fixtures";
import { layoutTree, type Box } from "../layout";
import { expandAll, sizeAt, treeAt, openedAt, type Detail } from "../detail";
import { buildTree } from "../tree";
import { createOpenNodes, type OpenWhat } from "./open-nodes";
import { arrangeOpen, faceOf, familyOf, openPlaces, viewToOpen } from "./open-tree";

const item = (holder: string, family: string, name: string): StudioItem => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [] });
const base: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: ["company", "unit:pay", "bot:led", "bot:sec"].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [], ...(id === "bot:sec" && { items: "withheld" as const }) })),
  places: [{ node: "unit:pay", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:sec", parent: "unit:pay" }],
  items: [item("bot:led", "mcp", "Planilha"), item("bot:led", "app", "Agenda"), item("bot:led", "skill", "Conferência")],
};
const LED = "company/unit:pay/bot:led", MAP = { width: 1440, height: 900 };
const opens = (...of: [string, OpenWhat][]) => new Map(of);
const show = (view: StudioView, open: ReadonlyMap<string, OpenWhat>, { detail = 3 as Detail, near = true, advanced = true, all = false } = {}) => {
  const showing = { detail, look: "structure" as const, advanced }, { tree: whole, at } = openPlaces(buildTree(view), view, open);
  const now = arrangeOpen(whole, treeAt(whole, showing), openedAt(whole, { ...showing, choice: all ? expandAll(whole) : new Map() }), at, near);
  return { whole, at, ...now };
};
const overlaps = (boxes: ReadonlyMap<string, Box>) => {
  const all = [...boxes];
  return all.flatMap(([a, one], at) => all.slice(at + 1).flatMap(([b, two]) => (one.x < two.x + two.width && two.x < one.x + one.width && one.y < two.y + two.height && two.y < one.y + one.height ? [`${a} ${b}`] : [])));
};

describe("where what is open goes in the tree", () => {
  it("is the family's own node, which holds what was under it and the families it goes with", () => {
    const { tree, opened, at } = show(base, opens(["bot:led", "tools"])), key = [...at.keys()][0]!;
    expect(at.get(key)).toEqual({ bot: "bot:led", what: "tools" });
    expect(tree.nodes.get(LED)!.children.map((one) => tree.nodes.get(one)!.name)).toEqual(["app", "skill"]);
    expect(tree.nodes.get(key)!.children).toEqual([]);
    expect([opened.has(LED), opened.has(key)]).toEqual([true, false]);
  });

  it("is there also for a family the bot has nothing of, and in the simple mode", () => {
    const { tree, at } = show(base, opens(["bot:led", "memory"]), { advanced: false }), key = [...at.keys()][0]!;
    expect(tree.nodes.get(LED)!.children).toEqual([key]);
    expect(tree.nodes.get(key)!.kind).toBe("family");
  });

  it("is the bot itself for its card, and then what it has is told by the card", () => {
    const { tree, at } = show(base, opens(["bot:led", "card"]), { detail: 4 });
    expect([...at.keys()]).toEqual([LED]);
    expect(tree.nodes.get(LED)!.children).toEqual([]);
    expect(show(base, opens(["bot:led", "card"]), { detail: 4, near: false }).tree.nodes.get(LED)!.children.length).toBeGreaterThan(0);
  });

  it("is nowhere for a bot whose resources this person does not see, nor for one that is gone", () => {
    expect(show(base, opens(["bot:sec", "tools"], ["bot:gone", "memory"])).at.size).toBe(0);
    expect(show(base, opens(["bot:sec", "card"])).at.size).toBe(1);
  });

  it("is the memory alone for such a bot: there the person has their own notes", () => {
    const { tree, at } = show(base, opens(["bot:sec", "memory"])), key = [...at.keys()][0]!;
    expect(at.get(key)).toEqual({ bot: "bot:sec", what: "memory" });
    expect(tree.nodes.get("company/unit:pay/bot:sec")!.children.map((one) => tree.nodes.get(one)!.kind)).toEqual(["family", "withheld"]);
    for (const what of ["tools", "folders", "skills", "routines", "links"] as const) expect(show(base, opens(["bot:sec", what])).at.size, what).toBe(0);
  });

  it("is a person's own node, which keeps the bot of theirs that hangs from it", () => {
    const view: StudioView = { ...base, nodes: [...base.nodes, { id: "person:p_lia", kind: "person", name: "Lia", can: [] }, { id: "bot:own", kind: "bot", name: "own", can: [] }],
      places: [...base.places, { node: "person:p_lia", parent: "unit:pay" }, { node: "bot:own", parent: "person:p_lia" }] };
    const lia = "company/unit:pay/person:p_lia", { tree, at } = show(view, opens(["person:p_lia", "person"]), { all: true });
    expect(at.get(lia)).toEqual({ bot: "person:p_lia", what: "person" });
    expect(tree.nodes.get(lia)!.children).toEqual([`${lia}/bot:own`]);
  });

  it("is the node of a group or of the company itself, which keeps what hangs from it", () => {
    for (const [node, key] of [["unit:pay", "company/unit:pay"], ["company", "company"]] as const) {
      const before = show(base, new Map(), { detail: 4 }).tree.nodes.get(key)!.children, { tree, at } = show(base, opens([node, "unit"]), { detail: 4 });
      expect([...at.keys()]).toEqual([key]);
      expect(tree.nodes.get(key)!.children).toEqual(before);
    }
  });

  it("changes nothing with nothing open", () => {
    const whole = buildTree(base), found = openPlaces(whole, base, new Map()), opened = new Set<string>();
    expect(found.tree).toBe(whole);
    expect(arrangeOpen(whole, whole, opened, found.at, true)).toEqual({ tree: whole, opened });
  });

  it("puts no box over another with ten open, and does not push the columns apart by their height", () => {
    const view = studioFixture(300), what: OpenWhat[] = ["tools", "memory", "card", "skills", "links"];
    const bots = view.nodes.filter(({ kind, items }) => kind === "bot" && !items).slice(0, 10).map(({ id }, at): [string, OpenWhat] => [id, what[at % what.length]!]);
    const { tree, opened, at } = show(view, new Map(bots), { all: true }), base = sizeAt(3);
    expect(at.size).toBe(10);
    const { boxes } = layoutTree(tree, opened, (node) => (at.has(node.key) ? { width: 462, height: 800, gapBy: base(node).height } : base(node)));
    for (const key of at.keys()) expect(boxes.has(key)).toBe(true);
    expect(overlaps(boxes)).toEqual([]);
    const [family] = [...at].find(([, { what }]) => what === "tools")!, bot = tree.nodes.get(family)!.parent!;
    const a = boxes.get(bot)!, b = boxes.get(family)!;
    expect(tree.nodes.get(bot)!.side === "left" ? a.x - b.x - b.width : b.x - a.x - a.width).toBeLessThan(400);
  });

  it("knows the family of each code", () => {
    expect(["mcp", "app", "folder", "memory", "skill", "routine", "coordination"].map(familyOf)).toEqual(["tools", "tools", "folders", "memory", "skills", "routines", undefined]);
  });
});

describe("the camera on opening", () => {
  const box = { x: 100, y: 50, width: 462, height: 500 };
  const seen = (view: { x: number; y: number; scale: number }, side?: "left" | "right") => {
    const face = faceOf(box, side, view.scale);
    return { left: view.x + face.x * view.scale, top: view.y + face.y * view.scale, right: view.x + (face.x + face.width) * view.scale, bottom: view.y + (face.y + face.height) * view.scale };
  };

  it("comes to life size with the whole node in view, from farther out", () => {
    for (const side of ["left", "right"] as const) for (const scale of [0.4, 0.8]) {
      const view = viewToOpen({ x: 1300, y: 800, scale }, box, side, MAP), { left, top, right, bottom } = seen(view, side);
      expect(view.scale).toBe(1);
      expect(Math.min(left, top)).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(MAP.width);
      expect(bottom).toBeLessThanOrEqual(MAP.height);
    }
  });

  it("stays over the foot of the map, where the small map and the message bar are, while there is room", () => {
    const { bottom } = seen(viewToOpen({ x: 300, y: 700, scale: 0.8 }, box, "right", MAP), "right");
    expect(bottom).toBeLessThanOrEqual(MAP.height - 140);
    const low = { width: 1000, height: 480 };
    expect(viewToOpen({ x: 0, y: 0, scale: 1 }, box, "right", low), "no room for both").toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("does not move when it is close and in view already", () => {
    const view = { x: 0, y: 0, scale: 1.2 };
    expect(viewToOpen(view, box, "right", MAP)).toBe(view);
  });

  it("keeps the face as wide on the screen under life size", () => {
    for (const scale of [0.78, 0.9, 1]) expect(faceOf(box, "right", scale).width * scale).toBeCloseTo(462 * 0.78, 5);
    const left = faceOf(box, "left", 1);
    expect(left.x + left.width, "beside what it hangs from").toBeCloseTo(box.x + box.width, 5);
  });
});

it("tells all that is open, the last one last, in the same map until it changes", () => {
  const open = createOpenNodes();
  open.open("bot:a", "memory");
  open.open("bot:b", "card");
  open.open("bot:a", "tools");
  const all = open.all();
  expect([...all]).toEqual([["bot:b", "card"], ["bot:a", "tools"]]);
  expect(open.all()).toBe(all);
  open.close("bot:b");
  expect([...open.all()]).toEqual([["bot:a", "tools"]]);
  expect(all.size).toBe(2);
});

it("leaves a margin around the node it goes to, also when that way it would only just fit", () => {
  const size = { width: 1440, height: 900 }, box = { x: 500, y: 200, width: 440 / 0.78, height: 300 };
  // At life size its left edge falls one pixel into the screen.
  const from = { x: 1 - 500 * 0.6, y: 0, scale: 0.6 }, next = viewToOpen(from, box, "right", size);
  expect(next.scale).toBe(1);
  expect(next.x + box.x).toBeGreaterThanOrEqual(12);
  // One that is there already stays, margin or not.
  const there = { x: 1 - 500, y: 0, scale: 1 };
  expect(viewToOpen(there, box, "right", size)).toBe(there);
});
