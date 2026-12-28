import { describe, expect, it } from "vitest";

import type { StudioItem, StudioNode } from "../../shared/studio.ts";
import { foldBranches } from "./branches.ts";

const node = (id: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name: id, can: [], ...more });
const item = (holder: string, family: string, name: string, key = name): StudioItem => ({ id: `${holder}/${family}/${key}`, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [] });

describe("the items of the closed branches", () => {
  const nodes = [node("company"), node("bot:a"), node("bot:b"), node("bot:c", { items: "withheld" }), node("bot:d")];
  const items = [item("company", "mcp", "notes"), item("bot:a", "mcp", "notes"), item("bot:b", "skill", "Closing", "s1"), item("bot:b", "mcp", "sheets"), item("bot:b", "mcp", "notes")];

  it("stay as names on the bot, by family, with the key where it is not the name", () => {
    const { nodes: told, items: kept } = foldBranches(nodes, items, new Set(["bot:a"]));
    expect(kept).toEqual([items[0], items[1]]);
    expect(told.find(({ id }) => id === "bot:b")).toEqual({ ...nodes[2], has: { mcp: ["notes", "sheets"], skill: [["Closing", "s1"]] } });
    for (const id of ["company", "bot:a", "bot:c", "bot:d"]) expect(told.find((one) => one.id === id), id).not.toHaveProperty("has");
  });

  it("are told the same whatever order they were read in", () => {
    expect(foldBranches(nodes, items.toReversed(), new Set()).nodes).toEqual(foldBranches(nodes, items, new Set()).nodes);
  });

  it("are refused where the id is not made of holder, family and key: the screen could not make it again", () => {
    const odd = { ...item("bot:b", "mcp", "x"), id: "else" };
    expect(() => foldBranches(nodes, [odd], new Set())).toThrow(/else/u);
  });
});
