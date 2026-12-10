import { describe, expect, it } from "vitest";

import { UPDATE_SOURCE as DESKTOP_SOURCE } from "../electron/update-source.mjs";
import { UPDATE_SOURCE } from "./update-source.ts";

describe("update source", () => {
  it("names the same place for the server and the desktop app", () => {
    expect(UPDATE_SOURCE).toEqual(DESKTOP_SOURCE);
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(UPDATE_SOURCE)).toBe(true);
  });
});
