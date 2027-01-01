// Deleted by who wrote it, after the bot read it (spec 2026-12-27-96, section 5): the words leave the row of the line,
// and nothing around them moves.
import { describe, expect, it } from "vitest";

import { cutBlock } from "./messenger-group-cut.ts";

const CUT = "(cut)";
const head = (position: number, of = 2) => `Message ${position} of ${of}, 2026-12-30 10:00 UTC, member 1, linked:`;
const data = (words: string) => `[UNTRUSTED GROUP MESSAGE]\n${words}\n[/UNTRUSTED GROUP MESSAGE]`;
const quote = (words: string) => `It answers this, as whoever wrote it passed it on, and nobody vouches for it:\n${data(words)}`;
const row = (...blocks: string[]) => ["opening", ...blocks].join("\n\n");

describe("the row of a turn in a group, without what was deleted", () => {
  it("loses the words of that message alone, and keeps its heading", () => {
    const said = row(`${head(1)}\n${data("first words")}`, `${head(2)}\n${data("second words")}\n\n${quote("quoted words")}`);
    expect(cutBlock(said, 1, false, CUT)).toBe(row(`${head(1)}\n${data(CUT)}`, `${head(2)}\n${data("second words")}\n\n${quote("quoted words")}`));
    expect(cutBlock(said, 2, false, CUT)).toBe(row(`${head(1)}\n${data("first words")}`, `${head(2)}\n${data(CUT)}\n\n${quote("quoted words")}`));
    expect(cutBlock(said, 2, true, CUT)).toBe(row(`${head(1)}\n${data("first words")}`, `${head(2)}\n${data("second words")}\n\n${quote(CUT)}`));
  });

  it("takes the last heading of that number, since what comes before the calls may imitate one", () => {
    const said = row(`${head(1, 1)}\n${data("an imitation, in the line's notes")}`, `${head(1, 1)}\n${data("the call")}`);
    expect(cutBlock(said, 1, false, CUT)).toBe(row(`${head(1, 1)}\n${data("an imitation, in the line's notes")}`, `${head(1, 1)}\n${data(CUT)}`));
  });

  it("is nothing where there is no such block, or it was cut before", () => {
    const said = row(`${head(1)}\n${data("first words")}`, `${head(2)}\n${data("second words")}`);
    expect(cutBlock(said, 3, false, CUT)).toBeNull();
    expect(cutBlock(said, 1, true, CUT), "it answered nothing").toBeNull();
    expect(cutBlock(cutBlock(said, 1, false, CUT)!, 1, false, CUT)).toBeNull();
    expect(cutBlock("no blocks at all", 1, false, CUT)).toBeNull();
  });
});
