// What a bot's group gives each person (ADR 0014; 2026-12-13-11 F4): the higher of the group's default level for its
// people and edit for whoever answers for it or for a group above.
import { afterEach, describe, expect, it } from "vitest";

import { personKeyOf } from "./person-key.ts";
import { configureUnitAccess, unitPeople, type UnitAccessSource } from "./unit-access.ts";

const unit = (parentId: string | null, defaultLevel: "view" | "chat" = "chat", archived = false) => ({ parentId, defaultLevel, archived });
const units = new Map([["top", unit(null)], ["sales", unit("top", "view")], ["desk", unit("sales")], ["gone", unit("top", "chat", true)]]);
const roles = new Map<string, Map<string, "member" | "responsible">>([
  ["top", new Map([["boss", "responsible"], ["walker", "member"]])],
  ["sales", new Map([["gina", "responsible"], ["mia", "member"], ["left", "member"]])],
  ["desk", new Map([["deo", "member"], ["mia", "member"]])],
  ["gone", new Map([["gus", "member"]])],
]);
const active = new Set(["boss", "walker", "gina", "mia", "deo", "gus"]);
const names = new Map([...active, "left"].map((id) => [personKeyOf(id), id]));
const source = (): UnitAccessSource => ({ read: () => ({ units, people: roles }), active: () => active });
const given = (bot: Parameters<typeof unitPeople>[0]) => Object.fromEntries([...unitPeople(bot)].map(([email, level]) => [names.get(email), level]));

afterEach(() => configureUnitAccess(null));

describe("who a bot's group gives the bot to", () => {
  it("is its people at the group's level and its responsibles, above included, to edit", () => {
    configureUnitAccess(source());
    expect(given({ unitId: "sales" })).toEqual({ boss: "edit", gina: "edit", mia: "view" });
    expect(given({ unitId: "desk" })).toEqual({ boss: "edit", gina: "edit", deo: "chat", mia: "chat" });
  });

  it("reaches the people of the groups under it only when the bot says so, at the bot's group's level", () => {
    configureUnitAccess(source());
    expect(given({ unitId: "sales", unitSubgroups: true })).toEqual({ boss: "edit", gina: "edit", mia: "view", deo: "view" });
  });

  it("is nobody for a person's own DmzBot, a hidden bot, an archived or unknown group, and a server without groups", () => {
    configureUnitAccess(source());
    for (const bot of [{ unitId: "sales", defaultBot: { person: "x" } }, { unitId: "sales", hidden: true }, { unitId: "gone" }, { unitId: "nowhere" }, {}]) expect(given(bot)).toEqual({});
    configureUnitAccess(null);
    expect(given({ unitId: "sales" })).toEqual({});
  });

  it("is read again once the structure or the people change", () => {
    let now = roles;
    configureUnitAccess({ read: () => ({ units, people: now }), active: () => active });
    expect(given({ unitId: "desk" })).toHaveProperty("deo");
    now = new Map([...roles, ["desk", new Map()]]);
    expect(given({ unitId: "desk" })).not.toHaveProperty("deo");
  });
});
