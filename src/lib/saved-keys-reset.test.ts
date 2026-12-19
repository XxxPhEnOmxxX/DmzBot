import { describe, expect, it } from "vitest";
import { savedKeysUnreadable } from "./saved-keys-reset";

describe("savedKeysUnreadable", () => {
  it("is false on a page", async () => {
    await expect(savedKeysUnreadable()).resolves.toBe(false);
  });
});
