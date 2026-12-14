import { afterEach, describe, expect, it } from "vitest";

import { chiefLevel, readPersonChiefWith, readTeamRolesWith } from "./chief-level.ts";
import { personKeyOf } from "./person-key.ts";

const ana = personKeyOf("ana"), diego = personKeyOf("diego");
const own = (person: string) => ({ defaultBot: { person } });

describe("a server person's own DmzBot holds a Chief's powers only while its person manages bots", () => {
  afterEach(() => { readPersonChiefWith(null); readTeamRolesWith(() => null); });

  it("has them when its person manages bots and is active, read again on every question", () => {
    let manages = new Set([ana]);
    readPersonChiefWith((person) => manages.has(person));
    expect([chiefLevel(own(ana)), chiefLevel(own(diego))]).toEqual([true, false]);
    manages = new Set();
    expect(chiefLevel(own(ana)), "after losing the permission").toBe(false);
    manages = new Set([diego]);
    expect([chiefLevel(own(ana)), chiefLevel(own(diego))]).toEqual([false, true]);
  });

  it("asks the directory with the key as it is, case and all", () => {
    const asked: string[] = [];
    readPersonChiefWith((person) => { asked.push(person); return true; });
    chiefLevel(own(` ${ana} `));
    expect(asked).toEqual([ana]);
    chiefLevel(own(ana.toLowerCase()));
    expect(asked, "a key is never lower-cased on the way").toEqual([ana, ana.toLowerCase()]);
  });

  it("has none without a resolved person: no person on the mark, or a person the directory does not know", () => {
    readPersonChiefWith(() => false);
    expect([chiefLevel({ defaultBot: {} }), chiefLevel(own(personKeyOf("nobody")))]).toEqual([false, false]);
  });

  it("leaves the Chief of Staff its powers", () => {
    readPersonChiefWith(() => false);
    expect(chiefLevel({ chiefOfStaff: true })).toBe(true);
  });
});
