// A group's coordinator leads the bots of its group and of those below, and no other (ADR 0033, 2026-12-13-11).
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { configureUnitAccess } from "./unit-access.ts";
import { coordinates, coordinatorsOf, holdsTeamTools, manages } from "./unit-chief.ts";

const unit = (parentId: string | null, archived = false) => ({ parentId, defaultLevel: "chat" as const, archived, name: "g" });
const bot = (id: string, unitId?: string, more: object = {}) => ({ id, name: id, unitId, ...more });
const top = bot("top", "company"), sales = bot("sales-lead", "sales"), clerk = bot("clerk", "sales"), field = bot("field", "field");
const ops = bot("ops-lead", "ops"), loose = bot("loose"), bots = [top, sales, clerk, field, ops, loose];

describe("who a group's coordinator leads", () => {
  beforeAll(() => configureUnitAccess({
    read: () => ({
      units: new Map([["company", unit(null)], ["sales", unit("company")], ["field", unit("sales")], ["ops", unit("company")]]),
      people: new Map(), coordinators: new Map([["company", "top"], ["sales", "sales-lead"], ["ops", "ops-lead"]]),
    }),
    active: () => new Set(),
  }));
  afterAll(() => configureUnitAccess(null));

  it("leads its group and those below", () => {
    expect([clerk, field].map((one) => coordinates(sales, one))).toEqual([true, true]);
    expect([sales, clerk, field, ops].map((one) => coordinates(top, one))).toEqual([true, true, true, true]);
  });

  it("leads no sibling group, no group above, no bot without a group, and not itself", () => {
    expect([ops, top, loose, sales].map((one) => coordinates(sales, one))).toEqual([false, false, false, false]);
  });

  it("leads nobody once it left the group, is hidden, or is not the coordinator", () => {
    expect(coordinates(bot("sales-lead", "ops"), clerk)).toBe(false);
    expect(coordinates({ ...sales, hidden: true }, clerk)).toBe(false);
    expect(coordinates(clerk, field)).toBe(false);
  });

  it("lists a bot's coordinators from its own group up", () => {
    expect(coordinatorsOf(bots, field).map((one) => one.id)).toEqual(["sales-lead", "top"]);
    expect(coordinatorsOf(bots, sales).map((one) => one.id)).toEqual(["top"]);
    expect(coordinatorsOf(bots, loose)).toEqual([]);
  });
});

describe("what a Chief's tool may act on, for a coordinator", () => {
  beforeAll(() => configureUnitAccess({
    read: () => ({ units: new Map([["sales", unit(null)], ["ops", unit(null)]]), people: new Map(), coordinators: new Map([["sales", "sales-lead"]]) }),
    active: () => new Set(),
  }));
  afterAll(() => configureUnitAccess(null));
  const never = () => false, always = () => true;

  it("holds the tools when it coordinates a group, and no other bot does", () => {
    expect([sales, clerk].map((one) => holdsTeamTools(one))).toEqual([true, false]);
  });

  it("acts in its branch whatever the department rule says, and nowhere outside it", () => {
    expect(manages(sales, clerk, never)).toBe(true);
    // The department rule would let any bot of a section through; a coordinator that is no Chief does not get that.
    expect(manages(sales, ops, always)).toBe(false);
  });

  it("keeps a Chief's own rule, added to its branch", () => {
    const chief = { ...sales, chiefOfStaff: true };
    expect(manages(chief, ops, always)).toBe(true);
    expect(manages(chief, clerk, never)).toBe(true);
    expect(manages(chief, ops, never)).toBe(false);
  });
});
