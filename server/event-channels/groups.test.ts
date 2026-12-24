import { expect, it } from "vitest";

import { type GroupWorld, membersOf } from "./groups.ts";

/** `sales` is the key that stays when the department is renamed. */
const world = (more: Partial<GroupWorld> = {}): GroupWorld => ({
  departments: new Map([["Vendas", "sales"], ["Suporte", "support"]]),
  bots: [{ id: "a", section: "Vendas" }, { id: "b", section: " Vendas " }, { id: "c", section: "Suporte" }, { id: "d" }],
  ...more,
});

it("reads a team from its department as it is now, by the key", () => {
  expect(membersOf({ team: "sales" }, world())).toEqual(["a", "b"]);
  expect(membersOf({ team: "Vendas" }, world())).toEqual([]);
});

it("follows a renamed department, and is empty once it is deleted", () => {
  const renamed = world({ departments: new Map([["Comercial", "sales"]]), bots: [{ id: "a", section: "Comercial" }, { id: "b", section: "Vendas" }] });
  expect(membersOf({ team: "sales" }, renamed)).toEqual(["a"]);
  expect(membersOf({ team: "sales" }, world({ departments: new Map() }))).toEqual([]);
});

it("leaves out of a team the hidden bots and a person's own DmzBot", () => {
  const bots = [{ id: "a", section: "Vendas", hidden: true }, { id: "b", section: "Vendas", owner: "p_1" }, { id: "c", section: "Vendas" }];
  expect(membersOf({ team: "sales" }, world({ bots }))).toEqual(["c"]);
});

it("keeps a list as it was written, without the deleted ones and the repeated ones", () => {
  expect(membersOf({ bots: ["d", "gone", "a", "d"] }, world())).toEqual(["d", "a"]);
});
