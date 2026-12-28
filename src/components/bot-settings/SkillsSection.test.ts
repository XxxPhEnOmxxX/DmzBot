import { afterAll, describe, expect, it, vi } from "vitest";

import type { ManagedSkill } from "./use-managed-skills";

// The settings components read `window` when they load; the src suite runs without one.
vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});
afterAll(() => vi.unstubAllGlobals());

const { skillSwitchOn } = await import("./use-managed-skills");

const imported = (fields: Partial<ManagedSkill>): ManagedSkill => ({
  name: "cli-jira",
  description: "Jira from the command line",
  enabled: true,
  source: "imported",
  warnings: [],
  origin: "imported",
  ...fields,
});

describe("an imported skill's switch", () => {
  it("is on for a skill that is on and in the bot's list", () => {
    expect(skillSwitchOn(imported({ listed: true }))).toBe(true);
  });

  it("is on for a skill that is on but found only when a task needs it, so one click turns it off", () => {
    expect(skillSwitchOn(imported({ listed: false }))).toBe(true);
  });

  it("is off for a skill that is off", () => {
    expect(skillSwitchOn(imported({ enabled: false, listed: false }))).toBe(false);
  });
});

// A group gives the skill to all its bots: switching it off on one bot opts that bot out, never the whole library.
describe("a skill the bot's group gives it", () => {
  it("is told apart from one assigned to the bot", async () => {
    const { fromGroup } = await import("./use-managed-skills");
    expect(fromGroup(imported({ origin: "library", via: "group" }))).toBe(true);
    expect(fromGroup(imported({ origin: "library", via: "assigned" }))).toBe(false);
  });
});
