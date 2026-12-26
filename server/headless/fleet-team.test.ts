// `--team NAME` picks a group's bots, those of the groups below included, or else a department's (2026-12-13-11, R8).
import { describe, expect, it } from "vitest";

import { selectBots } from "./fleet.ts";

const units = [
  { id: "sales", parentId: null, name: "Sales", people: [] },
  { id: "south", parentId: "sales", name: "South", people: [] },
  { id: "empty", parentId: null, name: "Empty", people: [] },
  { id: "a-qa", parentId: "sales", name: "QA", people: [] },
  { id: "b-qa", parentId: "south", name: "QA", people: [] },
];
const bots = [
  { id: "1", name: "Ada", unitId: "sales" }, { id: "2", name: "Ben", unitId: "south" },
  { id: "3", name: "Cy", section: "Sales" }, { id: "4", name: "Dee", section: "Design" }, { id: "5", name: "Eve", section: "Empty" },
];
const pick = (team: string) => selectBots(bots, { flags: { team }, positionals: [], verb: "bots pause" }, [], units);
const names = (team: string) => pick(team).bots.map((bot) => bot.name);

describe("--team", () => {
  it("takes a group's bots and those of the groups below, and the group over a department of the same name", () => {
    expect(names("sales")).toEqual(["Ada", "Ben"]);
    expect(pick("sales")).toMatchObject({ kind: "team", team: "Sales" });
    expect(names("South")).toEqual(["Ben"]);
  });

  it("takes a department's bots when no group has the name", () => {
    expect(names("Design")).toEqual(["Dee"]);
  });

  it("does not fall back to a department when the group of that name has no bot", () => {
    expect(() => pick("Empty")).toThrow(/no bots in the group "Empty"/);
  });

  it("refuses a name two groups share with none at the top", () => {
    expect(() => pick("QA")).toThrow(/2 groups have that name/);
  });
});
