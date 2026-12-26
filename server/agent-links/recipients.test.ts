import { describe, expect, it } from "vitest";

import { MAX_RECIPIENTS, recipientsOf, sameRecipient } from "./recipients.ts";

describe("an address a link may write to", () => {
  it("is compared in one form: case, spaces, a written name and a final dot", () => {
    for (const written of ["carla@example.com", "  Carla@Example.COM ", "Carla <carla@example.com>", "<carla@example.com.>", "José da Silva <carla@example.com>"]) {
      expect(sameRecipient(written), written).toEqual({ address: "carla@example.com" });
    }
  });

  it("is refused outside ASCII or under an xn-- domain, where one letter passes for another", () => {
    // The last one is the Kelvin sign, which lowercasing would turn into a plain k.
    for (const written of ["carla@exаmple.com", "cárla@example.com", "carla@xn--exmple-cua.com", "carla@mail.XN--p1ai", "\u212aarla@example.com"]) {
      expect(sameRecipient(written), written).toEqual({ refused: "script" });
    }
  });

  it("is refused when it is not one plain address", () => {
    for (const written of [
      "", "carla", "carla@example", "a@example.com, b@example.com", "a@example.com b@example.com", "a@@example.com",
      "evil@else.com, Carla <carla@example.com>", "\"evil@else.com\" <carla@example.com>", "carla@example.com\r\nBcc: evil@else.com",
      "Carla <carla@example.com> <evil@else.com>", "carla@example..com", 7, null,
    ]) {
      expect(sameRecipient(written), JSON.stringify(written)).toEqual({ refused: "format" });
    }
  });

  it("makes a list without repeats, at most ten, and none when one is bad", () => {
    expect(recipientsOf(["a@example.com", "A@example.com.", "b@example.com"])).toEqual({ addresses: ["a@example.com", "b@example.com"] });
    const many = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, n) => `p${n}@example.com`);
    expect(recipientsOf(many.slice(0, MAX_RECIPIENTS))).toMatchObject({ addresses: { length: 10 } });
    expect(recipientsOf(many)).toEqual({ refused: "many" });
    expect(recipientsOf(["a@example.com", "b@xn--p1ai.com"])).toEqual({ refused: "script" });
  });
});
