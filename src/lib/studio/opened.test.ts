import { beforeEach, describe, expect, it, vi } from "vitest";

import { studioFixture } from "./fixtures";
import { layoutTree } from "./layout";
import { openBots, loadOpened, openedByDefault, openedWith, saveOpened, type OpenedChoice } from "./opened";
import { buildTree } from "./tree";

const kept = new Map<string, string>();
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
const scope = { environment: "https://a.example", person: "rui" };
const choice: OpenedChoice = new Map([["company/unit:tax", true], ["company/unit:payables", false]]);
const drawn = (tree: ReturnType<typeof buildTree>, opened: ReadonlySet<string>) => layoutTree(tree, opened, () => ({ width: 10, height: 10 })).boxes.size;

beforeEach(() => { kept.clear(); vi.stubGlobal("localStorage", storage); });

describe("what is open at first", () => {
  it.each([300, 1200] as const)("stops at 60 nodes with %i", (size) => {
    const tree = buildTree(studioFixture(size)), count = drawn(tree, openedByDefault(tree));
    expect(count).toBeLessThanOrEqual(60);
    expect(count).toBeGreaterThan(30);
  });

  it("opens every unit of a small company, and never what a bot or a unit has", () => {
    const tree = buildTree(studioFixture(30)), opened = openedByDefault(tree);
    for (const node of tree.nodes.values()) expect(opened.has(node.key), node.key).toBe(node.children.length > 0 && (node.kind === "company" || node.kind === "unit"));
  });

  it("opens a small unit that fits after one that doesn't", () => {
    const tree = buildTree({ version: "1", root: "company", items: [], links: [], unavailable: [],
      nodes: [{ id: "company", kind: "company", name: "Acme", can: [] }, ...["unit:a", "unit:b", ...Array.from({ length: 8 }, (_, at) => `bot:${at}`)].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] }))],
      places: [{ node: "unit:a", parent: "company" }, { node: "unit:b", parent: "company" }, ...Array.from({ length: 8 }, (_, at) => ({ node: `bot:${at}`, parent: at < 7 ? "unit:a" : "unit:b" }))] });
    expect([...openedByDefault(tree, 5)]).toEqual(["company", "company/unit:b"]);
  });

  it("opens the company even when it alone passes the limit", () => {
    const tree = buildTree(studioFixture(30));
    expect([...openedByDefault(tree, 1)]).toEqual(["company"]);
  });

  describe("for the person who looks", () => {
    const named = (ids: readonly string[]) => ids.map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] }));
    const tree = buildTree({ version: "1", root: "company", items: [], links: [], unavailable: [],
      nodes: named(["company", "unit:a", "unit:b", "person:rui", "person:lia", "person:ana", "bot:rui", "bot:lia", "bot:x", "bot:y"]),
      places: [["unit:a", "company"], ["unit:b", "company"], ["person:rui", "unit:a"], ["person:rui", "unit:b"], ["person:lia", "unit:a"], ["person:ana", "unit:b"], ["bot:rui", "person:rui"], ["bot:lia", "person:lia"], ["bot:x", "unit:a"], ["bot:y", "unit:a"]].map(([node, parent]) => ({ node: node!, parent: parent! })) });

    it("opens their own node, in one of its places, and nobody else's", () => {
      const units = ["company", "company/unit:a", "company/unit:b"];
      expect(new Set(openedByDefault(tree))).toEqual(new Set(units));
      expect(new Set(openedByDefault(tree, 60, "person:rui"))).toEqual(new Set([...units, "company/unit:a/person:rui"]));
    });

    it("opens the way to it before the other units take the room", () => {
      expect(new Set(openedByDefault(tree, 5, "person:rui"))).toEqual(new Set(["company", "company/unit:a", "company/unit:a/person:rui"]));
    });

    it("opens nothing more for a person with no bot, or who is not in the reading", () => {
      for (const own of ["person:ana", "person:gone"]) expect(openedByDefault(tree, 3, own)).toEqual(openedByDefault(tree, 3));
    });
  });
});

describe("what a person opened and closed", () => {
  it("wins over what would be open", () => {
    expect([...openedWith(new Set(["company", "company/unit:payables"]), choice)]).toEqual(["company", "company/unit:tax"]);
  });

  it("comes back as it was kept", () => {
    saveOpened(scope, choice);
    expect(new Map(loadOpened(scope))).toEqual(new Map(choice));
  });

  it("belongs to one person in one environment", () => {
    saveOpened(scope, choice);
    expect(loadOpened({ ...scope, person: "lia" }).size).toBe(0);
    expect(loadOpened({ ...scope, environment: "https://b.example" }).size).toBe(0);
    saveOpened({ environment: "a:b", person: "c" }, choice);
    expect(loadOpened({ environment: "a", person: "b:c" }).size).toBe(0);
  });

  it("leaves nothing behind once it is empty", () => {
    saveOpened(scope, choice);
    saveOpened(scope, new Map());
    expect(kept.size).toBe(0);
  });

  it.each(["{", "null", "[]", "3", '{"open":"company"}', '{"open":[1],"closed":[]}', '{"open":[]}'])("falls to nothing chosen when the browser holds %s", (text) => {
    saveOpened(scope, choice);
    for (const key of kept.keys()) kept.set(key, text);
    expect(loadOpened(scope).size).toBe(0);
  });

  it("survives a browser that keeps nothing", () => {
    const refuse = () => { throw new Error("denied"); };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    expect(() => saveOpened(scope, choice)).not.toThrow();
    expect(loadOpened(scope).size).toBe(0);
    vi.stubGlobal("localStorage", undefined);
    expect(() => saveOpened(scope, choice)).not.toThrow();
    expect(loadOpened(scope).size).toBe(0);
  });

  it("keeps ids and no name", () => {
    const view = studioFixture(30), tree = buildTree(view);
    saveOpened(scope, new Map([...tree.nodes.keys()].map((key) => [key, true])));
    const text = [...kept].flat().join("\n");
    for (const { name } of [...view.nodes, ...view.items]) expect(text).not.toContain(name);
  });
});

describe("the bots whose items are in sight", () => {
  it("are those with a family open, not the ones only opened, whatever is above them", () => {
    const choice = new Map([
      ["company", true], ["company/unit:x/bot:a", true], ["company/unit:x/bot:b", true], ["company/unit:x/bot:b/family:bot:b:mcp", true],
      ["company/bot:c/family:bot:c:skill", false], ["company/unit:x/family:unit:x:mcp", true], ["company/bot:b/bot:d%2Fe/family:bot:d%2Fe:app", true],
      ["company/person:lia", true], ["company/person:rui/family:person:rui:person-channel", true],
    ]);
    expect([...openBots(choice)]).toEqual(["bot:b", "bot:d/e", "person:rui"]);
  });
});
