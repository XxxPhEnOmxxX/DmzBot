// Which bots have authority over which (2026-12-13-11): sharing a department gives it to two ordinary bots only when they
// also share a group, or neither has one, so that nothing widens when departments are no longer there to tell them apart.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { canManage } from "./peer-roster.ts";
import { mayAutomate, triggerTarget } from "./trigger-tools.ts";
import { configureUnitAccess } from "./unit-access.ts";

const bot = (id: string, unitId?: string, more: object = {}) => ({ id, name: id, unitId, ...more });
const lead = bot("lead", "sales"), clerk = bot("clerk", "sales"), field = bot("field", "field"), ops = bot("ops", "ops"), loose = bot("loose"), other = bot("other");

describe("authority follows the group once no department tells two bots apart", () => {
  it("holds between two bots of one group, or two of none, and no further", () => {
    expect([canManage(lead, clerk), canManage(loose, other)]).toEqual([true, true]);
    expect([canManage(clerk, ops), canManage(ops, field), canManage(loose, clerk), canManage(clerk, loose)]).toEqual([false, false, false, false]);
  });

  it("still asks for the department while there is one", () => {
    expect(canManage(bot("a", "sales", { section: "One" }), bot("b", "sales", { section: "Two" }))).toBe(false);
  });

  it("leaves a person's own DmzBot as it was, and treats a saved Chief as any bot", () => {
    expect(canManage(bot("chief", undefined, { chiefOfStaff: true }), ops)).toBe(false);
    expect(canManage(bot("mine", undefined, { defaultBot: {} }), ops)).toBe(true);
  });
});

describe("another bot's automations", () => {
  beforeAll(() => configureUnitAccess({
    read: () => ({
      units: new Map(["sales", "field", "ops"].map((id) => [id, { parentId: id === "field" ? "sales" : null, defaultLevel: "chat" as const, archived: false, name: id }])),
      people: new Map(), coordinators: new Map([["sales", "lead"]]),
    }),
    active: () => new Set(),
  }));
  afterAll(() => configureUnitAccess(null));
  const target = (from: ReturnType<typeof bot>, id: string) => triggerTarget(from, id, (wanted) => [lead, clerk, field, ops, loose].find((one) => one.id === wanted));

  it("are set up by the group's coordinator in its group and below", () => {
    expect(target(lead, "field")).toEqual({ forBot: { botId: "field", name: "field" } });
    expect(mayAutomate(lead, field)).toBe(true);
  });

  it("are refused outside the branch, and to a bot that coordinates nothing", () => {
    for (const [from, id] of [[lead, "ops"], [lead, "loose"], [clerk, "field"]] as const) expect(target(from, id), id).toMatchObject({ status: 403 });
  });
});
