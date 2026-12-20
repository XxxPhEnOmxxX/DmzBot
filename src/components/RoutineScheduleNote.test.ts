import { describe, expect, it } from "vitest";
import { schedulePlace } from "./RoutineScheduleNote";

describe("where a routine runs, said where it is scheduled", () => {
  it("a Cloud home runs it 24/7; another server while it runs", () => {
    expect(schedulePlace({ cloudHome: true })).toBe("cloud");
    expect(schedulePlace({ cloudHome: false })).toBe("server");
  });
});
