import { describe, expect, it, vi } from "vitest";

import { intlLocale } from "./i18n";
import { intervalLabel, scheduleLabel, scheduleSentence, warmWhenLabels, whenLabel } from "./schedule-label";

describe("schedule labels", () => {
  it.each([
    ["0 9 1 * *", "Monthly on day 1 at 9:00"],
    ["30 8 L * *", "Monthly on the last day at 8:30"],
    ["0 9 1 1 *", "Yearly on January 1 at 9:00"],
    ["0 9 * * 1#2", "Monthly on the second Monday at 9:00"],
    ["0 9 * * 1-5", "Every weekday at 9:00"],
    ["30 17 * * 5", "Weekly on Friday at 17:30"],
    ["0 9 1 * 1", "Cron 0 9 1 * 1"],
    ["*/15 9-17 * * 1-5", "Cron */15 9-17 * * 1-5"],
  ])("labels %s without inventing a meaning for arbitrary expressions", (expression, description) => {
    const schedule = { type: "cron" as const, expression, timeZone: "Asia/Kolkata" };
    expect(scheduleLabel(schedule)).toBe(`${description} India time`);
    expect(scheduleSentence(schedule)).toBe(`${description} India time`);
  });
  it("keeps interval restrictions in both compact labels and prose", () => {
    const schedule = { type: "interval" as const, everyMinutes: 5, anchorAt: 0,
      weekdays: [1, 2, 3, 4, 5], window: { start: "09:00", end: "17:00" },
      endsAt: new Date(2026, 8, 30, 23, 59).getTime() };
    for (const label of [scheduleLabel(schedule), scheduleSentence(schedule)]) {
      expect(label).toContain("weekdays");
      expect(label).toContain("until");
      expect(label).toContain("2026");
    }
  });
  it("names intervals", () => {
    expect(intervalLabel(5)).toBe("Every 5 min");
    expect(intervalLabel(60)).toBe("Every hour");
    expect(intervalLabel(120)).toBe("Every 2 hr");
    expect(intervalLabel(90)).toBe("Every 1 hr 30 min");
  });

  it("writes schedules as prose", () => {
    expect(scheduleSentence({ type: "interval", everyMinutes: 5, anchorAt: 0 })).toBe("every 5 minutes");
    expect(scheduleSentence({ type: "interval", everyMinutes: 60, anchorAt: 0 })).toBe("every hour");
    expect(scheduleSentence({ type: "interval", everyMinutes: 120, anchorAt: 0 })).toBe("every 2 hours");
    expect(scheduleSentence({ type: "interval", everyMinutes: 90, anchorAt: 0 })).toBe("every 1 hour 30 minutes");
    expect(scheduleSentence({ type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] })).toMatch(/^every weekday at /);
    expect(scheduleSentence({ type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] })).toMatch(/^every day at /);
    expect(scheduleSentence({ type: "daily", time: "09:00", weekdays: [3] })).toMatch(/^weekly on Wed at /);
    expect(scheduleSentence({ type: "once", at: Date.UTC(2026, 8, 5, 12) })).toMatch(/^once on /);
  });

  it("labels a change by time today and by date otherwise", () => {
    const now = Date.now();
    expect(whenLabel(now)).toBe(new Date(now).toLocaleTimeString(intlLocale(), { hour: "numeric", minute: "2-digit" }));
    const lastYear = new Date(now);
    lastYear.setFullYear(lastYear.getFullYear() - 1);
    expect(whenLabel(lastYear.getTime())).toBe(
      lastYear.toLocaleDateString(intlLocale(), { month: "short", day: "numeric" }),
    );
  });
});

describe("warming the words for when", () => {
  it("makes the browser's date and time words once it is idle, not before, and not after it was called off", () => {
    let run: (() => void) | undefined;
    vi.stubGlobal("requestIdleCallback", (work: () => void) => { run = work; return 7; });
    const off = vi.fn();
    vi.stubGlobal("cancelIdleCallback", off);
    const date = vi.spyOn(Date.prototype, "toLocaleDateString"), time = vi.spyOn(Date.prototype, "toLocaleTimeString");
    const stop = warmWhenLabels();
    expect(date).not.toHaveBeenCalled();
    run!();
    expect(date).toHaveBeenCalledTimes(1);
    expect(time).toHaveBeenCalledTimes(1);
    stop();
    expect(off).toHaveBeenCalledWith(7);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
