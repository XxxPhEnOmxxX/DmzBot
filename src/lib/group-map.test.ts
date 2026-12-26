import { describe, expect, it } from "vitest";

import { mayMoveBot } from "../../server/routes/bot-unit";
import type { OrgView } from "../../shared/org";
import { buildGroupMapSections, mayDropOnGroup } from "./group-map";

const view = (manages: string[], movable = ["a", "b"]): OrgView => ({
  version: 1, structure: false, reach: "open",
  units: [["u1", "Vendas"], ["u2", "Caixa"]].map(([id, name]) => ({ id: id!, parentId: null, name: name!, label: "", defaultLevel: "chat", manages: manages.includes(id!), ...(id === "u1" ? { coordinatorId: "a" } : {}) })),
  movable: movable.map((id) => ({ id, name: id, unitId: id === "a" ? "u1" : null })),
});
const bots = [{ id: "a", name: "A", unitId: "u1" }, { id: "c", name: "C", unitId: "u1" }, { id: "b", name: "B" }];

describe("the map's cards as groups", () => {
  it("draws every group, its coordinator apart, and the rest under no group", () => {
    const cards = buildGroupMapSections(bots, view([]).units);
    expect(cards.map(({ key, name, chiefs, members }) => [key, name, chiefs.map((bot) => bot.id), members.map((bot) => bot.id)]))
      .toEqual([["", "No group", [], ["b"]], ["u1", "Vendas", ["a"], ["c"]], ["u2", "Caixa", [], []]]);
  });
  it("has one card while the groups are not read, and no empty one for no group", () => {
    expect(buildGroupMapSections(bots, []).map((card) => [card.key, card.members.length])).toEqual([["", 3]]);
    expect(buildGroupMapSections([bots[0]!], view([]).units).map((card) => card.key)).toEqual(["u1", "u2"]);
  });
});

// Security: a drop on the map moves a bot, so it is offered to exactly whom the server and Settings → Groups allow.
describe("where a bot may be dropped", () => {
  const places = ["", "u1", "u2"];
  it.each([
    { who: "bots.manage", everyBot: true, manages: [] as string[] },
    { who: "a responsible of both", everyBot: false, manages: ["u1", "u2"] },
    { who: "a responsible of one", everyBot: false, manages: ["u1"] },
    { who: "nobody's responsible", everyBot: false, manages: [] as string[] },
  ])("matches the server's rule for $who, and refuses the rest", ({ everyBot, manages }) => {
    const seen = view(manages);
    for (const bot of seen.movable!) for (const to of places) {
      const from = bot.unitId ?? "";
      const allowed = from !== to && mayMoveBot({ everyBot, managesBot: true, managesUnit: (unit) => manages.includes(unit) }, bot.unitId, to || null);
      expect(mayDropOnGroup(seen, everyBot, bot.id, to), `${bot.id} ${from} to ${to}`).toBe(allowed);
    }
  });
  it("refuses a bot the server does not list as movable, and any drop before the groups are read", () => {
    expect(mayDropOnGroup(view(["u1", "u2"]), true, "c", "u2")).toBe(false);
    expect(mayDropOnGroup(null, true, "a", "u2")).toBe(false);
  });
});
