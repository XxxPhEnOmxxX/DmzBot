import { describe, expect, it } from "vitest";

import { readSaid } from "./group-said.ts";

describe("what a turn in a group ended with", () => {
  it("has to say only what is in the block, and asks for quiet only on a line of its own", () => {
    expect(readSaid("notes\n[SAY TO THE GROUP]\nWas it confirmed?\n[/SAY TO THE GROUP]\nmore notes")).toEqual({ say: "Was it confirmed?", quiet: false, rest: "notes\n[SAY TO THE GROUP]\nWas it confirmed?\n[/SAY TO THE GROUP]\nmore notes" });
    expect(readSaid("Fine, I will wait to be called.\n[SILENCE ASKED]")).toEqual({ say: null, quiet: true, rest: "Fine, I will wait to be called." });
    expect(readSaid("he wrote [SILENCE ASKED] here")).toMatchObject({ quiet: false });
  });

  it("says nothing with no block, an empty one or one never closed", () => {
    for (const text of ["notes", "[SAY TO THE GROUP]\n \n[/SAY TO THE GROUP]", "[SAY TO THE GROUP]\nhalf"]) expect(readSaid(text).say).toBeNull();
  });
});
