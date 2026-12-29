import { afterEach, describe, expect, it } from "vitest";

import { readPersonOrgWith, readPersonPowersWith, readTeamRolesWith, roleToolEnv, teamPowers } from "./team-powers.ts";
import { personKeyOf } from "./person-key.ts";

const ana = personKeyOf("ana"), diego = personKeyOf("diego");
const own = (person: string) => ({ defaultBot: { person } });

describe("a server person's own DmzBot holds a Chief's powers only while its person manages bots", () => {
  afterEach(() => { readPersonPowersWith(null); readTeamRolesWith(() => null); });

  it("has them when its person manages bots and is active, read again on every question", () => {
    let manages = new Set([ana]);
    readPersonPowersWith((person) => manages.has(person));
    expect([teamPowers(own(ana)), teamPowers(own(diego))]).toEqual([true, false]);
    manages = new Set();
    expect(teamPowers(own(ana)), "after losing the permission").toBe(false);
    manages = new Set([diego]);
    expect([teamPowers(own(ana)), teamPowers(own(diego))]).toEqual([false, true]);
  });

  it("asks the directory with the key as it is, case and all", () => {
    const asked: string[] = [];
    readPersonPowersWith((person) => { asked.push(person); return true; });
    teamPowers(own(` ${ana} `));
    expect(asked).toEqual([ana]);
    teamPowers(own(ana.toLowerCase()));
    expect(asked, "a key is never lower-cased on the way").toEqual([ana, ana.toLowerCase()]);
  });

  it("has none without a resolved person: no person on the mark, or a person the directory does not know", () => {
    readPersonPowersWith(() => false);
    expect([teamPowers({ defaultBot: {} }), teamPowers(own(personKeyOf("nobody")))]).toEqual([false, false]);
  });
});

describe("the bots shown the structure's tool", () => {
  afterEach(() => { readPersonPowersWith(null); readPersonOrgWith(null); });

  it("are each person's main one in server mode, whatever the person may do, and no other", () => {
    const alone = roleToolEnv({ defaultBot: {} });
    expect(alone, "a main bot with every power").toMatchObject({ DMZ_TEAM_TOOLS: "1", DMZ_DMZBOT_TOOLS: "1" });
    expect(alone, "no Studio outside server mode").not.toHaveProperty("DMZ_STUDIO");
    readPersonPowersWith(() => false);
    expect(roleToolEnv(own(ana))).toMatchObject({ DMZ_STUDIO: "1", DMZ_TEAM_TOOLS: "0" });
    expect(roleToolEnv(own("nobody's key"))).not.toHaveProperty("DMZ_STUDIO");
    readPersonPowersWith(() => true); readPersonOrgWith(() => true);
    expect(roleToolEnv({ id: "till", unitId: "u" })).not.toHaveProperty("DMZ_STUDIO");
  });
});
