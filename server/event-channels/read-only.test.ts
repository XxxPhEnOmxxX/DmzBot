import { describe, expect, it } from "vitest";

import { appToolProblem, mcpToolProblem } from "./read-only.ts";

describe("a channel's tools, which only read", () => {
  it("refuses one that reads and then changes (2026-12-31-02)", () => {
    expect(appToolProblem("GOOGLESHEETS_FIND_REPLACE", null)).toContain("only reads");
    expect(mcpToolProblem("find_or_create_record")).toContain("only reads");
    expect(appToolProblem("DRIVE_LIST_DELETED_FILES", null)).toBeNull();
    expect(mcpToolProblem("list_updates")).toBeNull();
  });
});
