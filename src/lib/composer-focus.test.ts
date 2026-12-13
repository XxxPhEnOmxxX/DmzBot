import { describe, expect, it } from "vitest";
import { setComposerFocused } from "./composer-focus";

describe("composer-focus", () => {
  it("handles missing thread ids safely", () => {
    expect(() => setComposerFocused(null, true)).not.toThrow();
    expect(() => setComposerFocused(undefined, false)).not.toThrow();
  });
});
