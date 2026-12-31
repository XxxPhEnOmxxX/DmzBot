import { describe, expect, it } from "vitest";

import type { StudioView } from "../../../shared/studio";
import { buildTree } from "./tree";
import { markedPlaces } from "./marks";

const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [], items: [],
  nodes: ["company", "unit:fin", "unit:pay", "bot:a", "bot:b"].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] })),
  places: [{ node: "unit:fin", parent: "company" }, { node: "unit:pay", parent: "unit:fin" }, { node: "bot:a", parent: "unit:pay" }, { node: "bot:b", parent: "unit:pay" }],
};
const tree = buildTree(view), key = (id: string) => tree.places.get(id)![0]!;

describe("markedPlaces", () => {
  it("marks a node that is drawn", () => {
    expect([...markedPlaces(tree, () => true, ["bot:a"])]).toEqual([[key("bot:a"), { own: true, inside: 0 }]]);
  });

  it("marks the nearest drawn above a closed branch, counting each once", () => {
    const drawn = new Set([tree.root, key("unit:fin")]);
    expect([...markedPlaces(tree, (one) => drawn.has(one), ["bot:a", "bot:b", "bot:a"])]).toEqual([[key("unit:fin"), { own: false, inside: 2 }]]);
  });

  it("marks the company by its own id and leaves out what the reading has not", () => {
    expect([...markedPlaces(tree, () => true, ["company", "bot:gone"])]).toEqual([[tree.root, { own: true, inside: 0 }]]);
  });
});
