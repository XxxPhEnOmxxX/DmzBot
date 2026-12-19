import { describe, expect, it } from "vitest";

import { UPDATE_SOURCE } from "./update-source.ts";

describe("update source", () => {
  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(UPDATE_SOURCE)).toBe(true);
  });
});
