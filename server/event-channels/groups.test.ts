import { expect, it } from "vitest";

import { type GroupWorld, membersOf } from "./groups.ts";

const world = (more: Partial<GroupWorld> = {}): GroupWorld => ({
  units: new Map(),
  bots: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
  ...more,
});

it("keeps a list as it was written, without the deleted ones and the repeated ones", () => {
  expect(membersOf({ bots: ["d", "gone", "a", "d"] }, world())).toEqual(["d", "a"]);
});

it("reads a group's own bots as they are now, without those below it, hidden ones and a person's own", () => {
  const units = new Map([["u_desk", "Desk"], ["u_night", "Desk / Night"]]);
  const bots = [{ id: "a", unitId: "u_desk" }, { id: "b", unitId: "u_night" }, { id: "c", unitId: "u_desk", hidden: true }, { id: "d", unitId: "u_desk", owner: "p_1" }];
  expect(membersOf({ unit: "u_desk" }, world({ units, bots }))).toEqual(["a"]);
  expect(membersOf({ unit: "u_desk" }, world({ units, bots: [{ id: "e", unitId: "u_desk" }] }))).toEqual(["e"]);
});

it("is empty for an archived group, and for a group that is not there", () => {
  const bots = [{ id: "a", unitId: "u_desk" }, { id: "b" }];
  expect(membersOf({ unit: "u_desk" }, world({ bots }))).toEqual([]);
  expect(membersOf({ unit: "sales" }, world({ units: new Map([["u_desk", "Desk"]]), bots }))).toEqual([]);
});
