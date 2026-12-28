import { describe, expect, it } from "vitest";

import type { StudioLink, StudioView } from "../../../shared/studio";
import { focusOf } from "./focus";
import { drawnLinks, drawnWork, handedNow, linksInUse, type Handed } from "./lines";
import { buildTree } from "./tree";

const link = (id: string, from: string, to: string, state = "active"): StudioLink => ({ id, from, to, kind: "agent", state, can: [] });
const PLACES: readonly [string, string][] = [
  ["unit:pay", "company"], ["unit:lab", "company"], ["unit:tax", "unit:pay"], ["bot:recon", "unit:pay"], ["bot:orders", "unit:pay"], ["bot:returns", "unit:tax"],
  ["bot:tests", "unit:lab"], ["bot:notes", "unit:lab"], ["person:rui", "unit:pay"], ["person:rui", "unit:lab"], ["bot:own", "person:rui"],
];
const view = (links: StudioLink[] = []): StudioView => ({
  version: "1", root: "company", unavailable: [], links, places: PLACES.map(([node, parent]) => ({ node, parent })),
  nodes: ["company", ...new Set(PLACES.map(([node]) => node))].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] })),
  items: [{ id: "i1", holder: "bot:recon", family: "skill", name: "Extrato", meaning: "assigned", origin: { kind: "own" }, can: [] }],
});
const tree = buildTree(view());
const PAY = "company/unit:pay", LAB = "company/unit:lab", RECON = `${PAY}/bot:recon`, TESTS = `${LAB}/bot:tests`;
const everything = new Set(tree.nodes.keys());
const closed = (...keys: string[]) => new Set([...everything].filter((key) => !keys.some((shut) => key.startsWith(`${shut}/`))));
const between = (lines: ReturnType<typeof drawnLinks>) => lines.map(({ from, to, count }) => [from, to, count]);

describe("the focus", () => {
  it("lights the way to the company, the branch and the linked bots", () => {
    const { path, lit } = focusOf(tree, [link("l1", "bot:recon", "bot:tests"), link("l2", "bot:notes", "bot:recon"), link("l3", "bot:orders", "bot:returns")], "bot:recon");
    expect(path).toEqual(["company", PAY, RECON]);
    const family = tree.nodes.get(RECON)!.children[0]!;
    expect(lit).toEqual(new Set(["company", PAY, RECON, family, tree.nodes.get(family)!.children[0]!, TESTS, `${LAB}/bot:notes`]));
  });

  it("lights every place of a person, and tells the way of the one that was pointed at", () => {
    const { lit } = focusOf(tree, [], "person:rui");
    for (const unit of [PAY, LAB]) for (const key of [unit, `${unit}/person:rui`, `${unit}/person:rui/bot:own`]) expect(lit.has(key), key).toBe(true);
    expect(focusOf(tree, [], "person:rui", `${LAB}/person:rui`).path).toEqual(["company", LAB, `${LAB}/person:rui`]);
  });

  it("is of nothing for a node that is not in the reading", () => {
    expect(focusOf(tree, [link("l1", "bot:recon", "bot:gone")], "bot:gone")).toEqual({ path: [], lit: new Set() });
    expect(focusOf(tree, [link("l1", "bot:recon", "bot:gone")], "bot:recon").lit.has("bot:gone")).toBe(false);
  });
});

describe("the lines of permission", () => {
  const links = [link("l1", "bot:recon", "bot:tests"), link("l2", "bot:orders", "bot:tests", "paused"), link("l3", "bot:notes", "bot:recon")];
  const all = (one: StudioLink[], drawn: ReadonlySet<string>) => drawnLinks(view(one), tree, drawn, "links", null, new Set());

  it("is one between two closed units, with the count, and parts when one opens", () => {
    const [line, ...others] = all(links, closed(PAY, LAB));
    expect(others).toEqual([]);
    expect(line).toMatchObject({ from: PAY, to: LAB, count: 3, state: "mixed", both: true, inUse: false });
    expect(between(all(links, closed(LAB)))).toEqual([[RECON, LAB, 2], [`${PAY}/bot:orders`, LAB, 1]]);
    expect(between(all(links, everything))).toEqual([[RECON, TESTS, 1], [`${PAY}/bot:orders`, TESTS, 1], [`${LAB}/bot:notes`, RECON, 1]]);
  });

  it("keeps the state and the way that all of them share", () => {
    const [line] = all([link("l1", "bot:recon", "bot:tests", "paused"), link("l2", "bot:orders", "bot:notes", "paused")], closed(PAY, LAB));
    expect(line).toMatchObject({ state: "paused", both: false, count: 2 });
  });

  it("does not show inside one closed unit, nor for one whose person is there too", () => {
    expect(all([link("l1", "bot:recon", "bot:returns")], closed(PAY))).toEqual([]);
    expect(all([link("l1", "person:rui", "bot:recon")], closed(PAY, LAB))).toEqual([]);
  });

  it("is one for a person drawn in two places", () => {
    const mine = [link("l1", "person:rui", "bot:recon")];
    expect(between(all(mine, everything))).toEqual([[`${LAB}/person:rui`, RECON, 1]]);
    expect(between(all(mine, closed(LAB)))).toEqual([[`${PAY}/person:rui`, RECON, 1]]);
  });

  it("neither draws nor counts one with an end out of the reading, or that has ended", () => {
    expect(all([link("l1", "bot:recon", "bot:gone"), link("l2", "bot:gone", "bot:tests"), link("l3", "bot:recon", "bot:tests", "ended")], closed(PAY, LAB))).toEqual([]);
    expect(all([...links, link("l4", "bot:recon", "bot:gone")], closed(PAY, LAB))[0]!.count).toBe(3);
  });

  it("shows, out of the look of links, only those of the focus and the ones in use", () => {
    for (const look of ["structure", "resources", "activity"] as const) {
      const of = (focus: string | null, inUse: string[] = [], drawn: ReadonlySet<string> = everything) => drawnLinks(view(links), tree, drawn, look, focus, new Set(inUse)).map((line) => line.links.map(({ id }) => id));
      expect(of(null)).toEqual([]);
      expect(of("bot:orders")).toEqual([["l2"]]);
      expect(of(null, ["l3"])).toEqual([["l3"]]);
      expect(of("unit:pay", [], closed(PAY))).toEqual([["l1", "l2"], ["l3"]]);
      expect(of("unit:pay")).toEqual([]);
    }
  });

  it("runs when any of those it stands for is in use", () => {
    const [line] = drawnLinks(view(links), tree, closed(PAY, LAB), "links", null, new Set(["l3"]));
    expect(line).toMatchObject({ inUse: true, count: 3 });
  });
});

describe("the links in use", () => {
  const used = (links: StudioLink[], from: string, to: string) => [...linksInUse(tree, links, [{ from, to }])];

  it("are the ones that let this work through, never the other way round", () => {
    const links = [link("l1", "bot:recon", "bot:tests"), link("l2", "bot:tests", "bot:recon"), link("l3", "unit:pay", "unit:lab")];
    expect(used(links, "bot:recon", "bot:tests")).toEqual(["l1"]);
    expect(used(links, "bot:returns", "bot:tests")).toEqual(["l3"]);
    expect(used(links, "bot:tests", "bot:returns")).toEqual([]);
  });

  it("knows a person's own agent by the person", () => {
    expect(used([link("l1", "person:rui", "bot:tests")], "bot:own", "bot:tests")).toEqual(["l1"]);
  });

  it("leaves out one that is not in force", () => {
    for (const state of ["paused", "pending", "expired", "ended"]) expect(used([link("l1", "bot:recon", "bot:tests", state)], "bot:recon", "bot:tests")).toEqual([]);
  });
});

describe("the work under way", () => {
  const handed = (from: string, to: string, queued = false): Handed => ({ from, to, ...(queued && { queued }) });
  const lines = (work: Handed[], drawn: ReadonlySet<string> = everything, links: StudioLink[] = []) =>
    drawnWork(tree, drawn, work, drawnLinks(view(links), tree, drawn, "activity", null, linksInUse(tree, links, work))).lines;

  it("is what the server says, the waiting apart from the running", () => {
    expect(handedNow({ running: [{ sourceBotId: "a", targetBotId: "b", threadId: "t" }], queued: [{ sourceBotId: "b", targetBotId: "c" }] }))
      .toEqual([{ from: "bot:a", to: "bot:b" }, { from: "bot:b", to: "bot:c", queued: true }]);
  });

  it("has a line with no link at all, inside one unit too", () => {
    expect(lines([handed("bot:recon", "bot:orders")])).toEqual([{ from: RECON, to: `${PAY}/bot:orders`, count: 1, queued: false, both: false, ends: [["bot:recon", "bot:orders"]] }]);
  });

  it("is one between two closed units, with the count, and none inside a closed one", () => {
    expect(lines([handed("bot:recon", "bot:tests"), handed("bot:orders", "bot:notes"), handed("bot:recon", "bot:orders")], closed(PAY, LAB))).toMatchObject([{ from: PAY, to: LAB, count: 2, both: false }]);
  });

  it("is running when any of it is, and goes both ways when it does", () => {
    expect(lines([handed("bot:recon", "bot:tests", true), handed("bot:tests", "bot:recon")])).toMatchObject([{ count: 2, queued: false, both: true }]);
    expect(lines([handed("bot:recon", "bot:tests", true)])).toMatchObject([{ queued: true }]);
  });

  it("leaves to the link in use the work that runs through it between the same two nodes", () => {
    const own = link("l1", "bot:recon", "bot:tests"), units = link("l3", "unit:pay", "unit:lab");
    expect(lines([handed("bot:recon", "bot:tests")], everything, [own])).toEqual([]);
    expect(lines([handed("bot:recon", "bot:tests", true)], everything, [own]), "waiting, it uses no link yet").toHaveLength(1);
    expect(lines([handed("bot:recon", "bot:tests")], everything, [units]), "the line of the units does not say which bots").toHaveLength(1);
  });

  it("says nothing of a bot that is not in the reading", () => {
    expect(lines([handed("bot:recon", "bot:hidden"), handed("bot:hidden", "bot:tests")])).toEqual([]);
  });

  it("puts no link in use while it only waits", () => {
    expect([...linksInUse(tree, [link("l1", "bot:recon", "bot:tests")], [handed("bot:recon", "bot:tests", true)])]).toEqual([]);
  });
});
