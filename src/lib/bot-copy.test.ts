import { describe, expect, it } from "vitest";

import { copyNotice } from "./bot-copy";

describe("what the screen says of a copy", () => {
  it("says nothing when the copy has what its source has", () => {
    expect(copyNotice("Ada copy", undefined)).toBeNull();
    expect(copyNotice("Ada copy", [])).toBeNull();
  });
  it("names what was left out, and that this person cannot give it", () => {
    expect(copyNotice("Ada copy", ["approvalMode", "computer"])).toBe(
      "Ada copy starts with less than the original: it asks before acting; it works on no computer. Your profile can't give a bot the rest.");
  });
  it("does not blame their profile for a folder that is gone", () => {
    expect(copyNotice("Ada copy", ["folderGone"])).toBe("Ada copy starts with less than the original: the original's working folder no longer exists.");
  });
});
