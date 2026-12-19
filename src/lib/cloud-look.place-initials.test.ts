import { describe, expect, it } from "vitest";

import { placeInitials } from "./cloud-look";

describe("placeInitials", () => {
  it("takes the first letter of up to two words, upper-cased", () => {
    expect(placeInitials("Client A")).toBe("CA");
    expect(placeInitials("Acme")).toBe("A");
    expect(placeInitials("  big   blue sky ")).toBe("BB");
    expect(placeInitials("")).toBe("");
    expect(placeInitials("éclair ñandú")).toBe("ÉÑ");
  });
});
