import { describe, expect, it } from "vitest";

import { litForLinking, nodeUnder, withTerms } from "./link-drag";
import type { StudioTree } from "./tree";

const node = (key: string, id: string, parent: string | null) => [key, { key, id, parent }] as const;
const tree = {
  root: "company",
  nodes: new Map([node("company", "company", null), node("company/unit:a", "unit:a", "company"), node("company/unit:b", "unit:b", "company"), node("company/unit:b/bot:x", "bot:x", "company/unit:b"), node("company/unit:c", "unit:c", "company")]),
  places: new Map([["company", ["company"]], ["unit:a", ["company/unit:a"]], ["unit:b", ["company/unit:b"]], ["bot:x", ["company/unit:b/bot:x"]], ["unit:c", ["company/unit:c"]]]),
} as unknown as StudioTree;

describe("pulling a line", () => {
  it("lights where it leaves, where it may land and the way to both, and nothing else", () => {
    const targets = [{ node: "bot:x", allowed: true }, { node: "unit:c", allowed: false, reason: "no" }];
    expect([...litForLinking(tree, "company/unit:a", targets)].sort()).toEqual(["company", "company/unit:a", "company/unit:b", "company/unit:b/bot:x"]);
    expect([...litForLinking(tree, "company/unit:a", null)].sort(), "while the places are asked for").toEqual(["company", "company/unit:a"]);
  });

  it("lands on the node the point is in", () => {
    const layout = { boxes: new Map([["company/unit:a", { x: 0, y: 0, width: 10, height: 10 }], ["company/unit:b", { x: 20, y: 0, width: 10, height: 10 }]]) };
    expect(nodeUnder(layout, { x: 25, y: 5 })).toBe("company/unit:b");
    expect(nodeUnder(layout, { x: 15, y: 5 })).toBeNull();
  });

  it("changes the terms of the operation, leaving out what is back at the start", () => {
    const made = { op: "create_agent_link" as const, from: { kind: "group" as const, id: "a" }, to: { kind: "group" as const, id: "c" } };
    const more = withTerms(made, { can: ["ask", "work"], rounds: 3, bothWays: true });
    expect(more).toEqual({ ...made, can: ["ask", "work"], rounds: 3, bothWays: true });
    expect(withTerms(more, { rounds: undefined, bothWays: false })).toEqual({ ...made, can: ["ask", "work"] });
  });
});
