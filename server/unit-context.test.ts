import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GENERAL_CONTEXTS_FILE, generalContextPrompt, writeGeneralContext } from "./general-context.ts";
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
  const contexts = createUnitContexts(file, join(folder, "unit-context-history.jsonl"));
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
    contexts.write("company", "We close on Sundays.", "p1");
    contexts.write("store", "The counter opens at nine.", "p1");
    contexts.write("other", "North only.", "p1");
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
      expect(teamContextPrompt(bot)).toBe(generalContextPrompt());
    }
    contexts.write("south", "x", "p1");
    expect(teamContextPrompt({ unitId: "south", defaultBot: true })).toBe("");
  });

  it("drops the farthest whole text past the limit and names its group without saying what it said", () => {
    const contexts = setUp();
    contexts.write("company", `SECRET ${"a".repeat(10_000)}`, "p1");
    contexts.write("south", "b".repeat(20_000), "p1");
    contexts.write("store", "c".repeat(3_000), "p1");
    const prompt = teamContextPrompt({ unitId: "store" });
    expect(prompt).toContain("b".repeat(20_000));
    expect(prompt).toContain("c".repeat(3_000));
    expect(prompt).not.toContain("SECRET");
    expect(prompt).toContain('left out for size: "Company"');
    expect(contexts.inheritedBytes(units, "store")).toBe(30_007);
  });

  it("keeps the file to the groups that have a text, within the limit", () => {
    const contexts = setUp();
    contexts.write("south", "Fridays are busy.", "p1");
    contexts.write("store", "x", "p1");
    contexts.write("store", "  ", "p1");
    expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).contexts)).toEqual(["south"]);
    expect(() => contexts.write("south", "é".repeat(UNIT_CONTEXT_MAX_BYTES / 2 + 1), "p1")).toThrow();
  });

  it("says it cannot read, to whoever asks to be told", () => {
    setUp();
    writeFileSync(file, "{broken");
    expect(() => teamContextPrompt({ unitId: "south" }, true)).toThrow();
    writeGeneralContext("Open at nine.");
    writeFileSync(GENERAL_CONTEXTS_FILE, "{broken");
    expect(() => teamContextPrompt({}, true)).toThrow();
    expect(teamContextPrompt({})).toBe("");
    rmSync(GENERAL_CONTEXTS_FILE);
    expect(teamContextPrompt({}, true)).toBe("");
  });

  it("never overwrites a file it cannot read", () => {
    const contexts = setUp();
    writeFileSync(file, "{broken");
    expect(teamContextPrompt({ unitId: "south" })).toBe("");
    expect(() => contexts.write("south", "new", "p1")).toThrow();
    expect(readFileSync(file, "utf8")).toBe("{broken");
  });
});

describe("the versions of a group's context", () => {
  const history = join(folder, "unit-context-history.jsonl");
  const clear = () => rmSync(history, { force: true, recursive: true });
  beforeEach(clear);
  afterEach(clear);

  it("keeps the text each write replaced, numbered, and nothing for a write that changes nothing", () => {
    const contexts = createUnitContexts(file, history);
    expect(contexts.previous("south")).toBeNull();
    expect(contexts.write("south", "one", "p1", 1)).toBe(1);
    expect(contexts.write("south", "two", "p2", 2)).toBe(2);
    expect(contexts.write("south", "two", "p2", 3)).toBeUndefined();
    contexts.write("store", "elsewhere", "p1", 4);
    expect(contexts.previous("south")).toEqual({ version: 2, text: "one" });
    expect(contexts.write("south", "one", "p1", 5)).toBe(3);
    expect(contexts.previous("south")).toEqual({ version: 3, text: "two" });
  });

  it("appends whole lines, so two writers and a line cut short lose nothing written after", () => {
    const first = createUnitContexts(file, history), second = createUnitContexts(file, history);
    first.write("south", "one", "p1");
    second.write("south", "two", "p2");
    appendFileSync(history, '{"unitId":"south","n":3,"before":"cut sh');
    first.write("south", "three", "p1");
    expect(second.previous("south")).toMatchObject({ text: "two" });
    const whole = readFileSync(history, "utf8").split("\n").filter((row) => row.endsWith("}"));
    expect(whole.map((row) => JSON.parse(row).before)).toEqual(["", "one", "two"]);
  });

  it("never reads the history to build a prompt, however long it grew", () => {
    const contexts = createUnitContexts(file, history);
    configureUnitContext({ contexts, units: () => units });
    contexts.write("south", "now", "p1");
    const prompt = teamContextPrompt({ unitId: "south" });
    for (let i = 0; i < 40; i += 1) contexts.write("south", `${i} ${"x".repeat(20_000)}`, "p1");
    contexts.write("south", "now", "p1");
    expect(teamContextPrompt({ unitId: "south" })).toBe(prompt);
    rmSync(history);
    mkdirSync(history);
    expect(teamContextPrompt({ unitId: "south" })).toBe(prompt);
  });
});

// A department has no context of its own: General is the server's, for bots in no group.
describe("the server's General context", () => {
  it("is read by a bot outside any group, whatever its department, and by no grouped bot", () => {
    const contexts = setUp();
    writeGeneralContext("Open at nine.", 1);
    try {
      expect(teamContextPrompt({ section: "Sales" } as { unitId?: string })).toContain("Open at nine.");
      contexts.write("south", "South only.", "p1");
      expect(teamContextPrompt({ unitId: "south" })).not.toContain("Open at nine.");
    } finally {
      writeGeneralContext("", 2);
    }
  });
});
