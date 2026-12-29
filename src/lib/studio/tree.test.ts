import { describe, expect, it } from "vitest";

import type { StudioItem, StudioNode, StudioPlace, StudioView } from "../../../shared/studio";
import { studioFixture } from "./fixtures";
import { botsUnder, buildTree, ITEM, FAMILY, isStructure, WITHHELD, type StudioTree } from "./tree";

const node = (id: string, name = id): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [] });
const item = (id: string, holder: string, family: string, name = id): StudioItem => ({ id, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [] });
const view = (nodes: StudioNode[], places: StudioPlace[], items: StudioItem[] = []): StudioView =>
  ({ version: "1", root: "company", nodes: [node("company", "Acme"), ...nodes], places, items, links: [], unavailable: [] });
const under = (tree: StudioTree, key: string) => tree.nodes.get(key)!.children.map((child) => tree.nodes.get(child)!.id);
const side = (tree: StudioTree, id: string) => tree.nodes.get(`company/${id}`)!.side;

describe("the tree of the Studio", () => {
  it("puts a person of two units in both places, as one node", () => {
    const tree = buildTree(view([node("unit:payables"), node("unit:tax"), node("person:rui", "Rui")], [
      { node: "unit:payables", parent: "company" }, { node: "unit:tax", parent: "company" },
      { node: "person:rui", parent: "unit:payables", role: "manager" }, { node: "person:rui", parent: "unit:tax" },
    ]));
    const keys = ["company/unit:payables/person:rui", "company/unit:tax/person:rui"];
    expect(tree.places.get("person:rui")).toEqual(keys);
    expect(keys.map((key) => tree.nodes.get(key))).toMatchObject([
      { key: keys[0], id: "person:rui", kind: "person", name: "Rui", parent: "company/unit:payables", level: 3, role: "manager" },
      { key: keys[1], id: "person:rui", parent: "company/unit:tax", level: 3 },
    ]);
  });

  it("shows nothing under a person where a bot turns to them, so the group counts only its own bots", () => {
    const tree = buildTree(view([node("unit:ops"), node("unit:top"), node("bot:a"), node("bot:own"), node("person:rui", "Rui")], [
      { node: "unit:ops", parent: "company" }, { node: "unit:top", parent: "company" }, { node: "bot:a", parent: "unit:ops" },
      { node: "person:rui", parent: "bot:a", role: "resource" }, { node: "person:rui", parent: "unit:top" }, { node: "bot:own", parent: "person:rui" },
    ]));
    expect(under(tree, "company/unit:ops/bot:a")).toEqual(["person:rui"]);
    expect(tree.places.get("bot:own")).toEqual(["company/unit:top/person:rui/bot:own"]);
    expect([...botsUnder(tree).get("company/unit:ops")!]).toEqual(["bot:a"]);
  });

  it("puts a bot in no unit under the company, whether or not the reading gives it a place", () => {
    const tree = buildTree(view([node("bot:placed"), node("bot:loose")], [{ node: "bot:placed", parent: "company" }]));
    expect(under(tree, "company").sort()).toEqual(["bot:loose", "bot:placed"]);
  });

  it("is the same with a bot's items as names, before its branch is asked for", () => {
    const places = [{ node: "bot:a", parent: "company" }];
    const whole = view([node("bot:a")], places, [item("bot:a/mcp/notes", "bot:a", "mcp", "notes"), item("bot:a/skill/s1", "bot:a", "skill", "Closing")]);
    const names = view([{ ...node("bot:a"), has: { mcp: ["notes"], skill: [["Closing", "s1"]] } }], places);
    expect(buildTree(names)).toEqual(buildTree(whole));
  });

  it("says that the channels did not load on each person, only to who would be told of everyone's", () => {
    const company = (allowed: boolean) => ({ ...node("company"), can: [{ op: "new_person", allowed }] }), places = [{ node: "person:lia", parent: "company" }, { node: "bot:a", parent: "company" }];
    const read = (allowed: boolean) => buildTree({ ...view([company(allowed), node("person:lia"), node("bot:a")], places), unavailable: ["person-channel"] });
    expect(read(true).nodes.get("company/person:lia/family:person:lia:person-channel")).toMatchObject({ kind: FAMILY, missing: true });
    expect([...read(true).nodes.values()].filter(({ kind }) => kind === FAMILY)).toHaveLength(1);
    expect([...read(false).nodes.values()].filter(({ kind }) => kind === FAMILY)).toEqual([]);
  });

  it("says how many a closed person has, with nothing under the family until they come", () => {
    const places = [{ node: "person:lia", parent: "company" }], key = "company/person:lia/family:person:lia:person-channel";
    const closed = buildTree(view([{ ...node("person:lia"), counts: { "person-channel": 2 } }], places)).nodes.get(key);
    expect(closed).toMatchObject({ kind: FAMILY, name: "person-channel", count: 2, children: [] });
    const open = buildTree(view([node("person:lia")], places, [item("person:lia/person-channel/web", "person:lia", "person-channel", "web")])).nodes.get(key)!;
    expect([open.count, open.children.length]).toEqual([undefined, 1]);
  });

  it("draws a kind it doesn't know, with what is under it", () => {
    const tree = buildTree(view([node("robot:arm", "Arm"), node("sensor:heat")], [{ node: "robot:arm", parent: "company" }, { node: "sensor:heat", parent: "robot:arm" }]));
    expect(tree.nodes.get("company/robot:arm")).toMatchObject({ kind: "robot", name: "Arm", children: ["company/robot:arm/sensor:heat"] });
  });

  it("puts a place whose parent did not come under the company", () => {
    const tree = buildTree(view([node("bot:a")], [{ node: "bot:a", parent: "unit:gone" }]));
    expect(under(tree, "company")).toEqual(["bot:a"]);
  });

  it("leaves out a place of a node that did not come, and the company as a child", () => {
    const tree = buildTree(view([node("unit:a")], [{ node: "unit:a", parent: "company" }, { node: "bot:gone", parent: "unit:a" }, { node: "company", parent: "unit:a" }]));
    expect([...tree.nodes.keys()]).toEqual(["company", "company/unit:a"]);
  });

  it("ends when units go round, and loses none of them nor what they hold", () => {
    const tree = buildTree(view([node("bot:in"), node("unit:a"), node("unit:b"), node("unit:self")], [
      { node: "bot:in", parent: "unit:a" }, { node: "unit:a", parent: "unit:b" }, { node: "unit:b", parent: "unit:a" }, { node: "unit:self", parent: "unit:self" },
    ]));
    for (const id of ["bot:in", "unit:a", "unit:b", "unit:self"]) expect(tree.places.get(id), id).toHaveLength(1);
    expect(under(tree, "company").sort()).toEqual(["unit:a", "unit:self"]);
  });

  it("gives one place to a node given twice under the same parent, and keeps its role", () => {
    const tree = buildTree(view([node("unit:a"), node("person:lia")], [{ node: "unit:a", parent: "company" }, { node: "person:lia", parent: "unit:a" }, { node: "person:lia", parent: "unit:a", role: "manager" }]));
    expect(tree.nodes.get("company/unit:a")!.children).toEqual(["company/unit:a/person:lia"]);
    expect(tree.nodes.get("company/unit:a/person:lia")!.role).toBe("manager");
  });

  it("follows the saved order; whatever has none goes last, by name", () => {
    const tree = buildTree(view([node("bot:z", "Zé"), node("bot:a2", "Ana 2"), node("bot:a10", "Ana 10"), node("bot:first", "Zulu"), node("bot:second", "Alfa")], [
      { node: "bot:z", parent: "company" }, { node: "bot:a10", parent: "company" }, { node: "bot:a2", parent: "company" },
      { node: "bot:second", parent: "company", order: 1 }, { node: "bot:first", parent: "company", order: 0 },
    ]));
    expect(under(tree, "company")).toEqual(["bot:first", "bot:second", "bot:a2", "bot:a10", "bot:z"]);
  });

  it("keeps the saved side, and gives the shorter one to what has none", () => {
    const bots = ["1", "2", "3", "4"].map((at) => node(`bot:${at}`));
    const tree = buildTree(view([node("unit:big"), node("unit:c"), node("unit:d"), ...bots], [
      { node: "unit:big", parent: "company", side: "right", order: 2 }, { node: "unit:c", parent: "company", order: 0 }, { node: "unit:d", parent: "company", order: 1 },
      ...bots.map(({ id }) => ({ node: id, parent: "unit:big" })),
    ]));
    expect(side(tree, "unit:big")).toBe("right");
    expect([side(tree, "unit:c"), side(tree, "unit:d")]).toEqual(["left", "left"]);
    expect(tree.nodes.get("company/unit:big/bot:1")!.side).toBe("right");
    expect(tree.nodes.get("company")!.side).toBeUndefined();
  });

  it("splits the company's branches between the two sides when none is saved", () => {
    const tree = buildTree(studioFixture(300)), root = tree.nodes.get(tree.root)!;
    const weight = { left: 0, right: 0 };
    for (const one of tree.nodes.values()) if (one.side && isStructure(one.kind)) weight[one.side]++;
    const biggest = Math.max(...root.children.map((key) => [...tree.nodes.values()].filter((one) => one.key === key || one.key.startsWith(`${key}/`)).filter(({ kind }) => isStructure(kind)).length));
    expect(Math.abs(weight.left - weight.right)).toBeLessThanOrEqual(biggest);
  });

  it("does not move a branch to the other side because a bot gained resources", () => {
    const nodes = [node("unit:a"), node("unit:b"), node("unit:c"), node("unit:d"), node("bot:x")];
    const places = [{ node: "unit:a", parent: "company" }, { node: "unit:b", parent: "company" }, { node: "unit:c", parent: "company" }, { node: "unit:d", parent: "company" }, { node: "bot:x", parent: "unit:a" }];
    const sides = (tree: StudioTree) => ["unit:a", "unit:b", "unit:c", "unit:d"].map((id) => side(tree, id));
    expect(sides(buildTree(view(nodes, places, Array.from({ length: 9 }, (_, at) => item(`i${at}`, "bot:x", "skill")))))).toEqual(sides(buildTree(view(nodes, places))));
  });

  it("groups what a node has by family, before its own branches", () => {
    const tree = buildTree(view([node("unit:a"), node("bot:x")], [{ node: "unit:a", parent: "company" }, { node: "bot:x", parent: "unit:a" }], [
      item("i1", "unit:a", "mcp", "Ledger"), item("i2", "bot:x", "skill", "Triage"), item("i3", "bot:x", "mcp", "Sheets"), item("i4", "bot:x", "mcp", "Calendar"), item("i5", "link:1", "permission", "Read"),
    ]));
    expect(tree.nodes.get("company/unit:a")!.children.map((key) => tree.nodes.get(key)!.kind)).toEqual([FAMILY, "bot"]);
    const families = tree.nodes.get("company/unit:a/bot:x")!.children.map((key) => tree.nodes.get(key)!);
    expect(families.map(({ name }) => name)).toEqual(["mcp", "skill"]);
    expect(families[0]!.children.map((key) => tree.nodes.get(key))).toMatchObject([{ id: "i4", kind: ITEM, name: "Calendar" }, { id: "i3", kind: ITEM, name: "Sheets" }]);
    expect(tree.places.has("i5")).toBe(false);
  });

  it("says under a bot that its resources are not for this person to see", () => {
    const secret: StudioNode = { ...node("bot:x"), items: "withheld" };
    const tree = buildTree({ ...view([secret, node("bot:y")], []), unavailable: ["skill"] });
    expect(tree.nodes.get("company/bot:x")!.children.map((key) => tree.nodes.get(key)!.kind)).toEqual([WITHHELD]);
  });

  it("names the families that could not be read, on whoever could have them", () => {
    const releases: StudioNode = { ...node("unit:a"), can: [{ op: "release_resource", allowed: true }] };
    const other: StudioNode = { ...node("unit:b"), can: [{ op: "release_resource", allowed: false, reason: "connectors.manage" }] };
    const tree = buildTree({ ...view([releases, other, node("bot:x"), node("person:rui")], [], [item("i1", "bot:x", "memory", "Notes")]), unavailable: ["event-channel", "link", "mcp", "person-channel", "skill"] });
    const missing = (key: string) => tree.nodes.get(key)!.children.map((child) => tree.nodes.get(child)!).filter((one) => one.missing).map(({ name }) => name);
    expect(missing("company/bot:x")).toEqual(["event-channel", "mcp", "skill"]);
    expect(missing("company/unit:a")).toEqual(["mcp"]);
    expect([missing("company/unit:b"), missing("company/person:rui")]).toEqual([[], []]);
    expect(tree.nodes.get("company/bot:x")!.children.map((key) => tree.nodes.get(key)!.name)).toEqual(["event-channel", "mcp", "memory", "skill"]);
  });

  it("does not confuse ids that hold the separator", () => {
    const tree = buildTree(view([node("bot:a"), node("bot:a/bot:b"), node("bot:b")], [{ node: "bot:a", parent: "company" }, { node: "bot:a/bot:b", parent: "company" }, { node: "bot:b", parent: "bot:a" }]));
    expect(tree.nodes.size).toBe(4);
  });

  it("draws the company alone, and even when its own node did not come", () => {
    expect([...buildTree(view([], [])).nodes.keys()]).toEqual(["company"]);
    expect([...buildTree({ ...view([], []), nodes: [] }).nodes.values()]).toEqual([{ key: "company", id: "company", kind: "company", name: "", parent: null, children: [], level: 1 }]);
  });

  it("gives the same tree for the same reading, whatever the order it came in", () => {
    const one = studioFixture(300);
    const back = { ...one, nodes: [...one.nodes].reverse(), places: [...one.places].reverse(), items: [...one.items].reverse() };
    expect([...buildTree(one).nodes]).toEqual([...buildTree(structuredClone(one)).nodes]);
    expect([...buildTree(back).nodes]).toEqual([...buildTree(one).nodes]);
  });
});

describe("the made-up organisations", () => {
  it.each([30, 300, 1200] as const)("have %i nodes, all in the tree and within the contract", async (size) => {
    const { studioViewSchema } = await import("../../../shared/studio");
    const one = studioFixture(size), tree = buildTree(one);
    expect(one.nodes).toHaveLength(size);
    expect(studioViewSchema.parse(one)).toEqual(one);
    for (const { id } of one.nodes) expect(tree.places.get(id)?.length, id).toBeGreaterThan(0);
    expect(new Set(one.nodes.map(({ kind }) => kind))).toEqual(new Set(["company", "unit", "bot", "person"]));
    expect([...tree.places.values()].some((keys) => keys.length > 1)).toBe(true);
    expect(one.nodes.some(({ items }) => items === "withheld")).toBe(true);
  });
});
