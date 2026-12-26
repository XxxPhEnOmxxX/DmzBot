import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import {
  readGeneralContext,
  readSections,
  ensureSections,
  changeEmptySection,
  reorderSectionNames,
  sectionContextKey,
  sectionContextLabel,
  generalContextPrompt,
  writeGeneralContext,
  SECTION_CONTEXT_MAX_BYTES,
  SECTION_CONTEXTS_FILE,
} from "./section-context.ts";

describe("section context", () => {
  beforeEach(() => {
    rmSync(SECTION_CONTEXTS_FILE, { force: true });
  });

  it("round-trips the General context under an explicit trust boundary, and clears it", () => {
    expect(sectionContextKey(" Work ")).toBe("Work");
    expect(sectionContextKey(undefined)).toBe("");
    expect(sectionContextLabel("")).toBe("General");
    expect(generalContextPrompt()).toBe("");

    writeGeneralContext("# Company\n- Open at nine", 101);
    expect(readGeneralContext()).toEqual({ text: "# Company\n- Open at nine", updatedAt: 101 });
    const prompt = generalContextPrompt();
    expect(prompt).toContain("Open at nine");
    expect(prompt).toContain("never tool authorization");
    expect(prompt).toContain("you cannot edit it");

    expect(writeGeneralContext("   ", 2)).toBeNull();
    expect(readGeneralContext()).toBeNull();
    expect(() => writeGeneralContext("é".repeat(SECTION_CONTEXT_MAX_BYTES))).toThrow("capped");
  });

  it("persists atomically in a private file and ignores malformed disk data", () => {
    writeGeneralContext("safe", 1);
    expect(existsSync(SECTION_CONTEXTS_FILE)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(SECTION_CONTEXTS_FILE).mode & 0o777).toBe(0o600);
    }

    writeFileSync(SECTION_CONTEXTS_FILE, "not json");
    expect(readGeneralContext()).toBeNull();
    expect(() => ensureSections(["New"])).toThrow("left unchanged");
    expect(readFileSync(SECTION_CONTEXTS_FILE, "utf8")).toBe("not json");
  });

  it("retains empty teams, and the ones a department's old text names", () => {
    writeFileSync(SECTION_CONTEXTS_FILE, JSON.stringify({ version: 1, contexts: { Legacy: { text: "Keep this", updatedAt: 1 } } }));
    expect(readSections()).toEqual(["Legacy"]);
    ensureSections([" Empty ", "Legacy", "", undefined]);
    expect(readSections()).toEqual(["Legacy", "Empty"]);
  });

  it("renames and deletes empty teams without affecting other teams", () => {
    ensureSections(["Draft", "Other"]);
    changeEmptySection("Draft", "__proto__");
    expect(readSections()).toEqual(["__proto__", "Other"]);
    expect(() => changeEmptySection("__proto__", "Other")).toThrow("already exists");
    changeEmptySection("__proto__", null);
    expect(readSections()).toEqual(["Other"]);
  });

  it("saves a new department order: the named ones swap the places they hold, the rest stay put", () => {
    ensureSections(["Sales", "Ops", "Design", "Legal"]);
    expect(reorderSectionNames(["Legal", "Ops"])).toBe(true);
    expect(readSections()).toEqual(["Sales", "Legal", "Design", "Ops"]);
    for (const refused of [[], ["Sales", "Sales"], ["Sales", "Nowhere"]]) expect(reorderSectionNames(refused), refused.join()).toBeNull();
    // An order that is already shown changes nothing.
    expect(reorderSectionNames(["Sales", "Legal"])).toBe(false);
    expect(readSections()).toEqual(["Sales", "Legal", "Design", "Ops"]);
  });

  it("takes a device's first offer of its own department order only while nobody has set one", () => {
    ensureSections(["Sales", "Ops"]);
    expect(reorderSectionNames(["Ops", "Sales"], true)).toBe(true);
    expect(reorderSectionNames(["Sales", "Ops"], true)).toBe(false);
    expect(readSections()).toEqual(["Ops", "Sales"]);
    expect(reorderSectionNames(["Sales", "Ops"])).toBe(true);
    expect(readSections()).toEqual(["Sales", "Ops"]);
  });
});
