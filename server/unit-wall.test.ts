import { afterEach, describe, expect, it } from "vitest";

import { canReach, unitWallRefusal, reachRefusal, refusalReason, setUnitWall, type RosterMember } from "./peer-roster.ts";
import { createUnitWall, UNIT_REACHES, unitWall, type UnitReach, type UnitWallSource } from "./unit-wall.ts";

// Groups: "north" has "north-night" under it; "south" is beside it.
const units = new Map([["north", { parentId: null }], ["north-night", { parentId: "north" }], ["south", { parentId: null }]]);
const bot = (id: string, unitId?: string, extra: Partial<RosterMember> = {}): RosterMember => ({ id, name: id, ...(unitId ? { unitId } : {}), ...extra });

const northLead = bot("north-lead", "north"), northHand = bot("north-hand", "north");
const nightLead = bot("night-lead", "north-night"), nightHand = bot("night-hand", "north-night");
const southLead = bot("south-lead", "south"), southHand = bot("south-hand", "south");
const loose = bot("loose");
const everyone = [northLead, northHand, nightLead, nightHand, southLead, southHand, loose];

const source = (reach: UnitReach, coordinators: Record<string, string> = { north: "north-lead", "north-night": "night-lead", south: "south-lead" }): UnitWallSource =>
  ({ reach: () => reach, units: () => units, coordinators: () => new Map(Object.entries(coordinators)) });
const reaches = (reach: UnitReach, from: RosterMember, target: RosterMember, coordinators?: Record<string, string>) =>
  unitWall(from, target, source(reach, coordinators)) === null;

afterEach(() => setUnitWall(null));

describe("the rule between groups", () => {
  it("lets the bots of one group reach each other whatever the setting says", () => {
    for (const reach of UNIT_REACHES) expect(reaches(reach, northHand, northLead)).toBe(true);
    for (const reach of UNIT_REACHES) expect(reaches(reach, nightHand, nightLead)).toBe(true);
  });

  it("never holds a bot without a group", () => {
    for (const reach of UNIT_REACHES) {
      expect(reaches(reach, loose, southHand)).toBe(true);
      expect(reaches(reach, southHand, loose)).toBe(true);
    }
  });

  it("open: any group reaches any group", () => {
    expect(reaches("open", northHand, southHand)).toBe(true);
    expect(reaches("open", nightHand, northHand)).toBe(true);
  });

  it("coordinators: crosses only from one group's coordinator to another's", () => {
    expect(reaches("coordinators", northLead, southLead)).toBe(true);
    expect(reaches("coordinators", nightLead, southLead)).toBe(true);
    expect(reaches("coordinators", northHand, southLead)).toBe(false);
    expect(reaches("coordinators", northLead, southHand)).toBe(false);
    expect(reaches("coordinators", northHand, southHand)).toBe(false);
  });

  it("coordinators: a group with no coordinator does not cross", () => {
    expect(reaches("coordinators", northHand, southLead, { south: "south-lead" })).toBe(false);
    expect(reaches("coordinators", southLead, northHand, { south: "south-lead" })).toBe(false);
  });

  it("closed: nothing crosses, coordinators included", () => {
    expect(reaches("closed", northLead, southLead)).toBe(false);
    expect(reaches("closed", southHand, northHand)).toBe(false);
  });

  it("a coordinator reaches its group and the ones below under every setting, never the ones beside or above", () => {
    for (const reach of UNIT_REACHES) {
      expect(reaches(reach, northLead, nightHand)).toBe(true);
      expect(reaches(reach, northLead, nightLead)).toBe(true);
    }
    expect(reaches("closed", northLead, southHand)).toBe(false);
    expect(reaches("closed", nightLead, northHand)).toBe(false);
    expect(reaches("coordinators", nightHand, northLead)).toBe(false);
  });

  it("ignores a coordinator record whose bot left the group", () => {
    expect(reaches("closed", northLead, southHand, { south: "north-lead" })).toBe(false);
  });
});

describe("reach with the group rule in it", () => {
  it("is narrowed by the rule and never widened: what the audiences already keep apart stays apart under every setting", () => {
    const mine = bot("mine", "north", { visibility: { people: ["a@x.io"] } });
    const theirs = bot("theirs", "north", { visibility: { people: ["b@x.io"] } });
    expect(canReach(mine, theirs)).toBe(false);
    for (const reach of UNIT_REACHES) {
      setUnitWall(createUnitWall(source(reach)));
      expect(canReach(mine, theirs)).toBe(false);
      for (const from of everyone) for (const target of everyone) {
        const withRule = canReach(from, target);
        setUnitWall(null);
        const without = canReach(from, target);
        setUnitWall(createUnitWall(source(reach)));
        expect(!withRule || without).toBe(true);
      }
    }
  });

  it("changes nothing where no bot is in a group", () => {
    const a = bot("a"), b = bot("b");
    setUnitWall(createUnitWall(source("closed")));
    expect(canReach(a, b)).toBe(true);
  });

  it("says why, to the bot and to the people, without speaking of departments", () => {
    setUnitWall(createUnitWall(source("coordinators")));
    expect(canReach(northHand, southHand)).toBe(false);
    expect(reachRefusal(northHand, southHand)).toContain("another group");
    expect(unitWallRefusal(northHand, southHand)).toContain("another group");
    expect(refusalReason(northHand, southHand)).toBe("rules");
  });
});

describe("what a grouped bot is told about reach", () => {
  const line = (reach: UnitReach, from: RosterMember, coordinators?: Record<string, string>) => createUnitWall(source(reach, coordinators)).line(from);

  it("says nothing to a bot without a group or when groups are open", () => {
    expect(line("open", northHand)).toBe("");
    expect(line("coordinators", loose)).toBe("");
    expect(line("closed", loose)).toBe("");
  });

  it("says it in at most 200 bytes, by where the bot stands", () => {
    const said = [line("coordinators", northHand), line("coordinators", northLead), line("coordinators", southHand, {}),
      line("closed", northHand), line("closed", northLead)];
    for (const one of said) expect(Buffer.byteLength(one)).toBeGreaterThan(0);
    for (const one of said) expect(Buffer.byteLength(one), one).toBeLessThanOrEqual(200);
    expect(new Set(said).size).toBe(said.length);
  });
});

describe("what a bot's overview says of its group's reach", () => {
  const said = (reach: UnitReach, from: RosterMember, coordinators?: Record<string, string>) => createUnitWall(source(reach, coordinators)).overview(from);

  it("says nothing for a bot without a group or while groups are open", () => {
    expect(said("open", northHand)).toBeUndefined();
    expect(said("coordinators", loose)).toBeUndefined();
  });

  it("goes by where the bot stands", () => {
    expect(said("coordinators", northLead)).toBe("crosses");
    expect(said("closed", northLead)).toBe("below");
    expect(said("coordinators", northHand)).toBe("through");
    expect(said("coordinators", southHand, {})).toBe("only");
    expect(said("closed", northHand)).toBe("only");
  });
});
