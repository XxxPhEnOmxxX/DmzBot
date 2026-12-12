import { describe, expect, it } from "vitest";
import { schedulePlace } from "./RoutineScheduleNote";

describe("where a routine runs, said where it is scheduled", () => {
  it("a Cloud home runs it 24/7; this computer and another server while they run", () => {
    expect(schedulePlace({ cloudHome: true, local: false })).toBe("cloud");
    expect(schedulePlace({ cloudHome: false, local: false })).toBe("server");
    expect(schedulePlace({ cloudHome: false, local: true })).toBe("local");
  });
});
