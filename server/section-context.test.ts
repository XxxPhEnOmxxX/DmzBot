import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import {
  readGeneralContext,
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
    expect(() => writeGeneralContext("new", 2)).toThrow();
    expect(readFileSync(SECTION_CONTEXTS_FILE, "utf8")).toBe("not json");
  });
});
