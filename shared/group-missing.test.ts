import { describe, expect, it } from "vitest";
import { missingOf } from "./group-missing.ts";

const whole = { bots: true, coordinator: true, resource: true, unconnected: false };

describe("what a group lacks", () => {
  it("tells of a bot missing a connection while the group is being put together or about to work", () => {
    expect(missingOf({ ...whole, unconnected: true }, true)).toEqual(["no-connection"]);
    expect(missingOf({ ...whole, unconnected: true }, false)).toEqual([]);
    expect(missingOf(whole, true)).toEqual([]);
  });
});
