// What a department's Chief of Staff did, and who does it once there is none (2026-12-13-11, R6). One case per item; the
// list only grows. While the Chief exists it keeps precedence, so each case runs a team with no Chief in it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { chiefTidies } from "./chief-of-staff.ts";
import { teamWideBots } from "./default-groups.ts";
import { selectGroupGoalCoordinator } from "./group-goal-run.ts";
import { configureUnitAccess } from "./unit-access.ts";
import { everyoneNote, leadIds } from "./unit-chief.ts";

const bot = (id: string, unitId?: string) => ({ id, name: id.toUpperCase(), unitId });
const boss = bot("boss", "company"), lead = bot("lead", "sales"), clerk = bot("clerk", "sales"), field = bot("field", "field"), ops = bot("ops", "ops"), loose = bot("loose");
const node = (parentId: string | null) => ({ parentId, defaultLevel: "chat" as const, archived: false, name: "g" });
beforeAll(() => configureUnitAccess({
  read: () => ({
    units: new Map([["company", node(null)], ["sales", node("company")], ["field", node("sales")], ["ops", node("company")]]),
    people: new Map(), coordinators: new Map([["company", "boss"], ["sales", "lead"]]),
  }),
  active: () => new Set(),
}));
afterAll(() => configureUnitAccess(null));

describe("closing a thread one teammate opened on another", () => {
  const opened = { openedBy: { botId: "x", name: "X", at: 1 } } as never;

  it("is the group coordinator's over its branch, and nobody's outside it", () => {
    expect(chiefTidies(lead, opened, clerk, field)).toBe(true);
    expect([chiefTidies(lead, opened, ops, field), chiefTidies(lead, opened, clerk, loose), chiefTidies(clerk, opened, lead, field)]).toEqual([false, false, false]);
  });
});

describe("who leads a team goal run when the room names nobody", () => {
  const lead2 = (members: ReturnType<typeof bot>[]) => selectGroupGoalCoordinator(members, { kind: "mentions" })?.id;

  it("is the coordinator of the group the room's bots share, else the first member", () => {
    expect([lead2([clerk, lead, field]), lead2([clerk, ops, boss]), lead2([clerk, loose, boss])]).toEqual(["lead", "boss", "clerk"]);
  });
});

describe("who sits in Everyone past eight bots", () => {
  it("is the coordinators where there is no Chief", () => {
    const many = [boss, lead, clerk, field, ops, loose, bot("m1", "ops"), bot("m2", "ops"), bot("m3", "ops")].map((one) => ({ ...one, visibility: "everyone" }));
    expect(teamWideBots({ bots: many } as never).map((one) => one.id)).toEqual(["boss", "lead"]);
  });
});

describe("an @everyone line sent to one bot", () => {
  it("says to that bot, in the turn's own text, that it decides who it concerns", () => {
    const note = (who: object, text = "@everyone status?") => everyoneNote(who as never, text);
    expect([note(lead), note({ id: "mine", defaultBot: {} })].map((line) => line.includes("decide who it concerns"))).toEqual([true, true]);
    // A bot that leads nothing only answers for itself.
    expect([note(clerk), note(lead, "status?")]).toEqual(["", ""]);
  });
});

describe("the coordinators over a bot", () => {
  it("are listed nearest first, its own included", () => {
    expect([leadIds("field"), leadIds("company"), leadIds(undefined)]).toEqual([["lead", "boss"], ["boss"], []]);
  });
});
