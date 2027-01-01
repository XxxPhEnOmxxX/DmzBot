import { describe, expect, it } from "vitest";
import { createUnconnected } from "./unconnected.ts";

const gate = createUnconnected({
  manages: (person, unitId) => person === "lia" && unitId === "ops",
  sees: (person, botId) => person === "lia" && botId !== "hidden",
  asks: (botId) => botId !== "fine",
});

describe("which bot is told as missing a connection", () => {
  it("is one with a request open, in a group the person manages, that they see", () => {
    expect(gate("lia", "a", "ops")).toBe(true);
    expect(gate("lia", "fine", "ops")).toBe(false);
  });
  it("is none in a group they do not manage, or of none, whatever they see", () => {
    expect(gate("lia", "a", "sales")).toBe(false);
    expect(gate("lia", "a", undefined)).toBe(false);
  });
  it("is none they do not see, and nothing to who sees nothing", () => {
    expect(gate("lia", "hidden", "ops")).toBe(false);
    expect(gate("rui", "a", "ops")).toBe(false);
  });
});
