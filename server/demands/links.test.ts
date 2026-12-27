import { describe, expect, it } from "vitest";

import type { DemandLink, DemandLinkKind } from "../../shared/demands.ts";
import { canLink, onClosed } from "./links.ts";

const link = (from: string, kind: DemandLinkKind, to: string): DemandLink => ({ from, to, kind });
const open = (...ids: string[]) => (id: string): boolean => ids.includes(id);

describe("linking", () => {
  it.each(["part", "depends"] as const)("refuses a cycle of %s, short or long", kind => {
    expect(canLink([], "a", "b", kind)).toBe(true);
    expect(canLink([link("a", kind, "b")], "b", "a", kind)).toBe(false);
    expect(canLink([link("a", kind, "b"), link("b", kind, "c")], "c", "a", kind)).toBe(false);
    expect(canLink([link("a", kind, "b"), link("b", kind, "c")], "a", "c", kind)).toBe(true);
  });

  it("refuses a part that would wait for its own whole", () => {
    expect(canLink([link("part", "part", "whole")], "part", "whole", "depends")).toBe(false);
    expect(canLink([link("part", "depends", "whole")], "part", "whole", "part")).toBe(false);
    expect(canLink([link("part", "part", "whole")], "whole", "part", "depends")).toBe(true);
  });

  it("never refuses a mere relation, except to itself", () => {
    expect(canLink([link("a", "related", "b"), link("a", "depends", "b")], "b", "a", "related")).toBe(true);
    for (const kind of ["part", "depends", "related"] as const) expect(canLink([], "a", "a", kind)).toBe(false);
  });
});

describe("closing a linked demand", () => {
  const parts = [link("p1", "part", "whole"), link("p2", "part", "whole")];
  it("wakes the whole at its last part only", () => {
    expect(onClosed({ id: "p1" }, parts, open("p2", "whole"))).toEqual([]);
    expect(onClosed({ id: "p2" }, parts, open("whole"))).toEqual([{ id: "whole", why: "dependency" }]);
  });

  it("wakes who depended on it, once nothing else holds it", () => {
    const links = [link("x", "depends", "a"), link("x", "depends", "b"), link("y", "depends", "a")];
    expect(onClosed({ id: "a" }, links, open("x", "y", "b"))).toEqual([{ id: "y", why: "dependency" }]);
    expect(onClosed({ id: "b" }, links, open("x", "y"))).toEqual([{ id: "x", why: "dependency" }]);
  });

  it("wakes a demand once when it is both, and none that closed, is only related or is the other end", () => {
    const links = [link("a", "part", "w"), link("w", "depends", "a"), link("a", "related", "r"), link("a", "depends", "z"), link("gone", "depends", "a")];
    expect(onClosed({ id: "a" }, links, open("w", "r", "z"))).toEqual([{ id: "w", why: "dependency" }]);
  });
});
