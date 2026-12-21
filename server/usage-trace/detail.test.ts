import { describe, expect, it } from "vitest";
import { toolDetail } from "./detail.ts";

describe("tool detail of a skill load", () => {
  it("names the skill, never a file or arguments", () => {
    expect(toolDetail("mcp__agents__skill_read", { name: "dashboards" })).toBe("dashboards");
    expect(toolDetail("skill_read", JSON.stringify({ name: "dashboards", file: "private.md" }))).toBe("dashboards");
    expect(toolDetail("Skill", { skill: "pdf", args: "PRIVATE ARGS" })).toBe("pdf");
  });
  it("says nothing when the call names no skill", () => {
    expect(toolDetail("Skill", { args: "PRIVATE ARGS" })).toBeUndefined();
    expect(toolDetail("skill_read", { file: "private.md" })).toBeUndefined();
  });
});
