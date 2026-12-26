// What a group's coordinator is told among its teammates (ADR 0033, 2026-12-13-11): it may set up its own group's bots.
// A bot that coordinates nothing reads the same words as before, and the coordinator's cost no more a turn.
import { afterAll, describe, expect, it } from "vitest";

import { peerRosterPrompt } from "./peer-roster.ts";
import { configureUnitAccess } from "./unit-access.ts";

const unit = { parentId: null, defaultLevel: "chat" as const, archived: false };
const lead = { id: "lead", name: "Lead", unitId: "u1" }, clerk = { id: "clerk", name: "Clerk", unitId: "u1" };

describe("the teammate rules a coordinator reads", () => {
  const before = peerRosterPrompt([clerk], lead).rules;
  configureUnitAccess({ read: () => ({ units: new Map([["u1", unit]]), people: new Map(), coordinators: new Map([["u1", "lead"]]) }), active: () => new Set() });
  afterAll(() => configureUnitAccess(null));

  it("say it sets up its group's bots, and no longer that only a Chief of Staff does", () => {
    const { rules } = peerRosterPrompt([clerk], lead);
    expect(rules).toContain("You coordinate your group");
    expect(rules).toContain("list_team_setup and propose_team_setup");
    expect(rules).not.toContain("unless you are a Chief of Staff");
    expect(rules).not.toContain("For requested bot creation or team configuration");
    expect(Buffer.byteLength(rules)).toBeLessThan(Buffer.byteLength(before));
  });

  it("are unchanged, byte for byte, for a bot that coordinates nothing", () => {
    expect(peerRosterPrompt([lead], clerk).rules).toBe(before);
  });

  it("name no Chief of Staff to either, and send a teammate's setup request to who does it now", () => {
    for (const rules of [before, peerRosterPrompt([clerk], lead).rules]) expect(rules).not.toMatch(/Chief/);
    expect(before).toContain("your group's coordinator or the person's DmzBot");
  });
});
