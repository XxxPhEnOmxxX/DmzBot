// The group's people reach a bot through the same questions its department's do (2026-12-13-11 F4).
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { audienceOf, departmentHasExtraPeople, departmentLevel, departmentShares } from "./department-access.ts";
import { personKeyOf } from "./person-key.ts";
import { configureUnitAccess } from "./unit-access.ts";

const units = new Map([["u", { parentId: null, defaultLevel: "chat" as const, archived: false }]]);
const structure = { units, people: new Map([["u", new Map([["mia", "member" as const], ["gina", "responsible" as const]])]]) };
const mia = personKeyOf("mia"), gina = personKeyOf("gina");
const bot = { id: "b", unitId: "u", createdBy: "boss@acme.test", visibility: { people: ["extra@acme.test"] } };

beforeEach(() => configureUnitAccess({ read: () => structure, active: () => new Set(["mia", "gina"]) }));
afterEach(() => configureUnitAccess(null));

describe("a bot in a group", () => {
  it("is seen by the group's people beside whoever it was shared with, at the level the group gives", () => {
    expect(audienceOf(bot)).toEqual({ people: expect.arrayContaining(["extra@acme.test", mia, gina]) });
    expect([departmentLevel(bot, undefined, mia), departmentLevel(bot, "gina@acme.test", gina), departmentLevel(bot, "other@acme.test", personKeyOf("other"))]).toEqual(["chat", "edit", "none"]);
    expect([departmentShares(bot), departmentHasExtraPeople(bot)]).toEqual([true, true]);
  });

  it("stays as open as it was when open to everyone, and a private one with no group gives nobody anything", () => {
    expect(audienceOf({ ...bot, visibility: undefined })).toBe("everyone");
    expect([audienceOf({ visibility: { people: [] } }), departmentShares({ visibility: { people: [] } })]).toEqual(["admins", false]);
  });
});
