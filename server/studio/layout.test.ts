import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { STUDIO_ROOT, type StudioNode, type StudioPlace } from "../../shared/studio.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { createLayout, type LayoutActor } from "./layout.ts";

let identity: ReturnType<typeof temporaryIdentity>;
let layout: ReturnType<typeof createLayout>;
beforeEach(() => { identity = temporaryIdentity(); layout = createLayout(identity.db, () => 5); });
afterEach(() => identity.close());

/** The tree of these tests: Tax, Ops and Law under the company, Desk and the bots a, b and c in Ops. */
const TREE: Record<string, string> = {
  "unit:tax": STUDIO_ROOT, "unit:ops": STUDIO_ROOT, "unit:law": STUDIO_ROOT,
  "unit:desk": "unit:ops", "bot:a": "unit:ops", "bot:b": "unit:ops", "bot:c": "unit:ops",
};
/** Someone's reading of it: `may` are the nodes they arrange, everything unless said. */
function reader({ tree = TREE, hidden = [], may }: { tree?: Record<string, string>; hidden?: string[]; may?: string[] } = {}): LayoutActor & { nodes: StudioNode[]; places: StudioPlace[] } {
  const node = (id: string): StudioNode => ({ id, kind: id.split(":")[0]!, name: id, can: [{ op: "arrange", allowed: may ? may.includes(id) : true }] });
  const shown = Object.entries(tree).filter(([id]) => !hidden.includes(id));
  return { by: "p", nodes: [node(STUDIO_ROOT), ...shown.map(([id]) => node(id))], places: shown.map(([id, parent]) => ({ node: id, parent })) };
}
/** The children of a node in the order the reading sends them. */
const under = (parent: string, who = reader()) =>
  layout.ordered(who.places, who.nodes).filter((place) => place.parent === parent).sort((a, b) => a.order! - b.order!).map((place) => place.node);
const refusal = (work: () => void) => {
  try { work(); } catch (error) { return (error as { code?: string }).code; }
  return null;
};

describe("the order the reading sends", () => {
  it("is by name while nobody arranged anything", () => {
    expect(under(STUDIO_ROOT)).toEqual(["unit:law", "unit:ops", "unit:tax"]);
    expect(under("unit:ops")).toEqual(["bot:a", "bot:b", "bot:c", "unit:desk"]);
  });

  it("puts a node first, or after the one named", () => {
    layout.arrange(reader(), { node: "bot:c", parent: "unit:ops", after: null });
    expect(under("unit:ops")).toEqual(["bot:c", "bot:a", "bot:b", "unit:desk"]);
    layout.arrange(reader(), { node: "bot:c", parent: "unit:ops", after: "bot:b" });
    expect(under("unit:ops")).toEqual(["bot:a", "bot:b", "bot:c", "unit:desk"]);
  });

  it("keeps the last of two writes on the same node", () => {
    layout.arrange(reader(), { node: "unit:tax", parent: STUDIO_ROOT, after: null, side: "left" });
    layout.arrange({ ...reader(), by: "q" }, { node: "unit:tax", parent: STUDIO_ROOT, after: "unit:law", side: "right" });
    expect(under(STUDIO_ROOT)).toEqual(["unit:law", "unit:tax", "unit:ops"]);
    expect(layout.read().get("unit:tax")).toMatchObject({ parent: STUDIO_ROOT, side: "right", by: "q", at: 5 });
  });

  it("sends a node that changed parent, and one nobody arranged, to the end", () => {
    layout.arrange(reader(), { node: "bot:c", parent: "unit:ops", after: null });
    layout.arrange(reader(), { node: "unit:desk", parent: "unit:ops", after: "bot:c" });
    const moved = reader({ tree: { ...TREE, "bot:c": "unit:tax", "bot:z": "unit:tax", "bot:0": "unit:ops" } });
    layout.arrange(moved, { node: "bot:z", parent: "unit:tax", after: null });
    expect(under("unit:tax", moved)).toEqual(["bot:z", "bot:c"]);
    expect(under("unit:ops", moved)).toEqual(["unit:desk", "bot:0", "bot:a", "bot:b"]);
  });

  it("has no gap where a hidden node is, and keeps that node's place", () => {
    for (const [node, after] of [["bot:c", null], ["bot:b", "bot:c"], ["bot:a", "bot:b"]] as const) layout.arrange(reader(), { node, parent: "unit:ops", after });
    const partial = reader({ hidden: ["bot:b"] });
    const orders = layout.ordered(partial.places, partial.nodes).filter((place) => place.parent === "unit:ops").map((place) => [place.node, place.order]);
    expect(Object.fromEntries(orders)).toEqual({ "bot:c": 0, "bot:a": 1, "unit:desk": 2 });
    layout.arrange(partial, { node: "unit:desk", parent: "unit:ops", after: "bot:c" });
    expect(under("unit:ops")).toEqual(["bot:c", "unit:desk", "bot:b", "bot:a"]);
  });

  it("says the side only of the company's children, and keeps it when a write does not name one", () => {
    layout.arrange(reader(), { node: "unit:ops", parent: STUDIO_ROOT, after: null, side: "right" });
    layout.arrange(reader(), { node: "unit:ops", parent: STUDIO_ROOT, after: "unit:law" });
    const sides = (tree: Record<string, string>) => { const who = reader({ tree }); return layout.ordered(who.places, who.nodes).filter((place) => place.side).map((place) => [place.node, place.side]); };
    expect(sides(TREE)).toEqual([["unit:ops", "right"]]);
    expect(sides({ ...TREE, "unit:ops": "unit:tax" })).toEqual([]);
  });
});

describe("who arranges, and what", () => {
  it("is who may arrange the parent: a responsible in their branch and not outside it", () => {
    const answering = reader({ may: ["unit:ops", "unit:desk"] });
    layout.arrange(answering, { node: "bot:b", parent: "unit:ops", after: null });
    expect(under("unit:ops")[0]).toBe("bot:b");
    // Ops itself is among the company's children: its place there is not theirs to choose.
    for (const node of ["unit:ops", "unit:tax"]) expect(refusal(() => layout.arrange(answering, { node, parent: STUDIO_ROOT, after: null }))).toBe("denied");
    expect(layout.read().has("unit:ops")).toBe(false);
  });

  it("answers for a hidden node what it answers for one that does not exist", () => {
    const partial = reader({ hidden: ["bot:b", "unit:law"] });
    const tries = (gone: string, group: string) => [
      { node: "bot:a", parent: "unit:ops", after: gone }, { node: gone, parent: "unit:ops", after: null }, { node: "bot:a", parent: group, after: null },
    ].map((request) => refusal(() => layout.arrange(partial, request)));
    expect(tries("bot:b", "unit:law")).toEqual(["missing", "missing", "missing"]);
    expect(tries("bot:nobody", "unit:nobody")).toEqual(tries("bot:b", "unit:law"));
  });

  it("refuses a parent the node is not in, a neighbour from elsewhere and itself as the neighbour", () => {
    expect(refusal(() => layout.arrange(reader(), { node: "bot:a", parent: "unit:tax", after: null }))).toBe("parent");
    expect(refusal(() => layout.arrange(reader(), { node: "bot:a", parent: "unit:ops", after: "unit:tax" }))).toBe("missing");
    expect(refusal(() => layout.arrange(reader(), { node: "bot:a", parent: "unit:ops", after: "bot:a" }))).toBe("missing");
  });

  it("refuses a side outside the company's children", () => {
    expect(refusal(() => layout.arrange(reader(), { node: "bot:a", parent: "unit:ops", after: null, side: "left" }))).toBe("side");
    expect(layout.read().size).toBe(0);
  });

  it("refuses what has no place of its own to arrange, as a person in two groups", () => {
    const who = reader();
    who.nodes.push({ id: "person:lia", kind: "person", name: "Lia", can: [] });
    who.places.push({ node: "person:lia", parent: "unit:ops" }, { node: "person:lia", parent: "unit:tax" });
    expect(refusal(() => layout.arrange(who, { node: "person:lia", parent: "unit:ops", after: null }))).toBe("fixed");
    layout.arrange(who, { node: "bot:b", parent: "unit:ops", after: "unit:desk" });
    expect(layout.read().has("person:lia")).toBe(false);
    expect(under("unit:ops", who)).toEqual(["bot:a", "bot:c", "unit:desk", "bot:b", "person:lia"]);
  });
});
