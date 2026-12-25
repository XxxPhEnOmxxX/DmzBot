import { describe, expect, it } from "vitest";

import { groupOptions, inGroup, NO_GROUP } from "./group-filter";
import type { OrgUnitView } from "../../shared/org";

const unit = (id: string, name: string, parentId: string | null = null) => ({ id, name, parentId }) as OrgUnitView;
const units = [unit("s", "Sales"), unit("n", "North", "s"), unit("o", "Support"), unit("e", "Empty")];
const bots = [{ unitId: "n" }, { unitId: "o" }, { unitId: "e", hidden: true }, {}];

describe("filtering by group", () => {
  it("offers the groups holding a shown bot, in themselves or below, named by their path", () => {
    expect(groupOptions(units, bots)).toEqual([{ id: "s", label: "Sales" }, { id: "n", label: "Sales / North" }, { id: "o", label: "Support" }, { id: NO_GROUP, label: "No group" }]);
    expect(groupOptions(units, [{ unitId: "o" }])).toEqual([{ id: "o", label: "Support" }]);
    expect(groupOptions(units, [{}])).toEqual([]);
  });

  it("takes under No group the bots in none, a group that no longer exists included", () => {
    expect([{}, { unitId: "gone" }, { unitId: "o" }].map((bot) => inGroup(units, bot, NO_GROUP))).toEqual([true, true, false]);
    expect(inGroup(units, undefined, NO_GROUP)).toBe(false);
  });

  it("takes a bot of the group or of a group below it, and no bot without one", () => {
    expect(inGroup(units, { unitId: "n" }, "s")).toBe(true);
    expect(inGroup(units, { unitId: "n" }, "n")).toBe(true);
    expect(inGroup(units, { unitId: "o" }, "s")).toBe(false);
    expect(inGroup(units, {}, "s")).toBe(false);
    expect(inGroup(units, undefined, "s")).toBe(false);
  });
});
