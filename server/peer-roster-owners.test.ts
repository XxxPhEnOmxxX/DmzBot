import { describe, expect, it } from "vitest";

import { canManage, canReach, hasAuthority, reachablePeers } from "./peer-roster.ts";

const ADA = "ada@acme.test", BOB = "bob@acme.test";
// Acme: Fox and Owl work on Product A for Bob; Tech Lead works on Product A too but reports to Ada. Both "Chiefs" are
// records an older server saved: they give nobody authority across groups.
const team = [
  { id: "ada-chief", name: "Ada's Chief", chiefOfStaff: true, createdBy: ADA },
  { id: "bob-chief", name: "Bob's Chief", chiefOfStaff: true, createdBy: ADA, reportsTo: BOB },
  { id: "fox", name: "Fox", section: "Product A", unitId: "product-a", createdBy: ADA, reportsTo: BOB },
  { id: "owl", name: "Owl", section: "Product A", unitId: "product-a", createdBy: BOB },
  { id: "lead", name: "Tech Lead", section: "Product A", unitId: "product-a", createdBy: BOB, reportsTo: ADA },
  { id: "seo", name: "SEO", section: "SEO/SEA", unitId: "seo", createdBy: ADA },
];
const bot = (id: string) => team.find((one) => one.id === id)!;
const ids = (bots: ReadonlyArray<{ id: string }>) => bots.map((one) => one.id).sort();
const everyoneBut = (id: string) => ids(team.filter((one) => one.id !== id));

describe("bots that have owners", () => {
  it("gives a saved Chief no authority over its person's bots in other groups", () => {
    expect(ids(team.filter((one) => one.id !== "ada-chief" && hasAuthority(bot("ada-chief"), one)))).toEqual(["bob-chief"]);
    expect(canManage(bot("bob-chief"), bot("fox"))).toBe(false);
    expect(hasAuthority(bot("lead"), bot("bob-chief"))).toBe(false);
  });

  it("reaches every bot, whoever owns it", () => {
    expect(ids(reachablePeers(team, bot("ada-chief")))).toEqual(everyoneBut("ada-chief"));
    expect(canReach(bot("lead"), bot("bob-chief"))).toBe(true);
    expect(ids(reachablePeers(team, bot("fox")))).toEqual(everyoneBut("fox"));
  });
});
