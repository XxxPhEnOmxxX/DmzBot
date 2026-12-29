import { describe, expect, it } from "vitest";

import { citedSkills, decide, workDaysAfter, type LedgerTurn } from "./decide.ts";

const START = Date.UTC(2026, 0, 10, 15);
const turn = (day: number, more: Partial<LedgerTurn> = {}, hour = 12): LedgerTurn => ({ at: new Date(Date.UTC(2026, 0, 10 + day, hour)).toISOString(), turn: true, botId: "b", driverKind: "claudeAgent", ...more });

describe("working days since a skill was last used", () => {
  it("counts UTC days with a turn of the bot, each once, and not the day of the use", () => {
    expect(workDaysAfter([turn(0, {}, 23), turn(1), turn(1, {}, 20), turn(3)], "b", START)).toEqual({ days: 2, unproven: false });
    expect(workDaysAfter([], "b", START)).toEqual({ days: 0, unproven: false });
  });

  it("turns the day in UTC", () => {
    const late = Date.UTC(2026, 0, 10, 23, 59, 59);
    expect(workDaysAfter([{ ...turn(0), at: "2026-01-10T23:59:59.500Z" }, { ...turn(0), at: "2026-01-11T00:00:00.000Z" }], "b", late).days).toBe(1);
  });

  it("leaves out side calls, rows from before the mark, other bots and what came before", () => {
    expect(workDaysAfter([turn(1, { turn: undefined }), turn(2, { botId: "other" }), turn(-5)], "b", START)).toEqual({ days: 0, unproven: false });
  });

  it("says when a turn since then ran on an engine whose reads are not proven, the same day too", () => {
    expect(workDaysAfter([turn(0, { driverKind: "piAgent" }, 16)], "b", START)).toEqual({ days: 0, unproven: true });
    expect(workDaysAfter([turn(0, { driverKind: "piAgent" }, 14), turn(1)], "b", START)).toEqual({ days: 1, unproven: false });
    expect(workDaysAfter([turn(1, { driverKind: "piAgent", turn: undefined })], "b", START).unproven).toBe(false);
  });
});

describe("what becomes of a skill", () => {
  const free = { protected: false, unproven: false };
  it("nothing until 14 working days, idle until 30, archived from there", () => {
    expect([0, 13, 14, 29, 30, 200].map((days) => decide({ ...free, days }))).toEqual(["keep", "keep", "idle", "idle", "archive", "archive"]);
  });
  it("nothing while it is protected or an engine is not proven", () => {
    expect(decide({ ...free, days: 99, protected: true })).toBe("keep");
    expect(decide({ ...free, days: 99, unproven: true })).toBe("keep");
  });
});

describe("skills a text names", () => {
  it("anywhere in it, whole, as /name or $name", () => {
    expect([...citedSkills(["Every Monday, do /invoice then stop.", "/recap", "use $steered.", "(/quoted)"])].sort()).toEqual(["invoice", "quoted", "recap", "steered"]);
    const long = citedSkills(["run /invoice-long now"]);
    expect([long.has("invoice-long"), long.has("invoice")]).toEqual([true, false]);
    expect(citedSkills(["the invoice, please", ""]).size).toBe(0);
  });
});
