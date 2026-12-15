import { describe, expect, it } from "vitest";
import { TEAM_SESSION_MAX_MS, teamSessionExpiresAt } from "./cloud-team.ts";

describe("a team session", () => {
  it("ends within the hour of its pairing, however much it is used", () => {
    expect(TEAM_SESSION_MAX_MS).toBe(3_600_000);
    expect(teamSessionExpiresAt(1_000, 1_000 + 30 * 24 * 3_600_000)).toBe(1_000 + TEAM_SESSION_MAX_MS);
    expect(teamSessionExpiresAt(1_000, 1_000 + 60_000)).toBe(1_000 + 60_000);
  });
});
