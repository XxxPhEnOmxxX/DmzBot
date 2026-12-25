import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { sectionContextSystemPrompt } from "./section-context.ts";
import { configureUnitContext, createUnitContexts, teamContextPrompt, UNIT_CONTEXT_MAX_BYTES } from "./unit-context.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-unit-context-"));
const file = join(folder, "unit-contexts.json");
const units = new Map([
  ["company", { parentId: null, name: "Company", archived: false }],
  ["south", { parentId: "company", name: "South", archived: false }],
  ["store", { parentId: "south", name: "Store 1", archived: false }],
  ["other", { parentId: "company", name: "North", archived: false }],
]);
const setUp = () => {
  const contexts = createUnitContexts(file);
  configureUnitContext({ contexts, units: () => units });
  return contexts;
};
afterEach(() => {
  configureUnitContext(null);
  rmSync(file, { force: true });
});

describe("a group's context in a bot's prompt", () => {
  it("is inherited from the top down, and never comes from a group beside", () => {
    const contexts = setUp();
    contexts.write("company", "We close on Sundays.");
    contexts.write("store", "The counter opens at nine.");
    contexts.write("other", "North only.");
    const prompt = teamContextPrompt({ unitId: "store" });
    expect(prompt.indexOf("We close on Sundays.")).toBeGreaterThan(0);
    expect(prompt.indexOf("The counter opens at nine.")).toBeGreaterThan(prompt.indexOf("We close on Sundays."));
    expect(prompt).toContain('"Company"');
    expect(prompt).not.toContain("North only.");
    expect(teamContextPrompt({ unitId: "store" })).toBe(prompt);
  });

  it("leaves a bot with no group, or whose groups say nothing, byte for byte as before", () => {
    const contexts = setUp();
    for (const bot of [{ section: "Sales" }, { section: "Sales", unitId: "south" }, { unitId: "gone" }]) {
      expect(teamContextPrompt(bot)).toBe(sectionContextSystemPrompt(bot.section));
    }
    contexts.write("south", "x");
    expect(teamContextPrompt({ unitId: "south", defaultBot: true })).toBe("");
  });

  it("drops the farthest whole text past the limit and names its group without saying what it said", () => {
    const contexts = setUp();
    contexts.write("company", `SECRET ${"a".repeat(10_000)}`);
    contexts.write("south", "b".repeat(20_000));
    contexts.write("store", "c".repeat(3_000));
    const prompt = teamContextPrompt({ unitId: "store" });
    expect(prompt).toContain("b".repeat(20_000));
    expect(prompt).toContain("c".repeat(3_000));
    expect(prompt).not.toContain("SECRET");
    expect(prompt).toContain('left out for size: "Company"');
    expect(contexts.inheritedBytes(units, "store")).toBe(30_007);
  });

  it("keeps the file to the groups that have a text, within the limit", () => {
    const contexts = setUp();
    contexts.write("south", "Fridays are busy.");
    contexts.write("store", "x");
    contexts.write("store", "  ");
    contexts.forget("south");
    expect(JSON.parse(readFileSync(file, "utf8")).contexts).toEqual({});
    expect(() => contexts.write("south", "é".repeat(UNIT_CONTEXT_MAX_BYTES / 2 + 1))).toThrow();
  });

  it("never overwrites a file it cannot read", () => {
    const contexts = setUp();
    writeFileSync(file, "{broken");
    expect(teamContextPrompt({ unitId: "south" })).toBe("");
    expect(() => contexts.write("south", "new")).toThrow();
    expect(readFileSync(file, "utf8")).toBe("{broken");
  });
});
