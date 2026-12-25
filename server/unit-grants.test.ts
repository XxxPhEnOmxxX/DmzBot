import { expect, it } from "vitest";

import { unitLine } from "./unit-grants.ts";

const unit = (parentId: string | null, archived = false) => ({ parentId, archived });

it("is the group and those above it, and nothing where one of them is gone, archived or loops", () => {
  const units = new Map([["top", unit(null)], ["mid", unit("top")], ["leaf", unit("mid")], ["old", unit("top", true)], ["under-old", unit("old")], ["orphan", unit("gone")], ["a", unit("b")], ["b", unit("a")]]);
  expect(unitLine(units, "leaf")).toEqual(["leaf", "mid", "top"]);
  for (const id of [null, undefined, "nowhere", "old", "under-old", "orphan", "a"]) expect(unitLine(units, id), String(id)).toEqual([]);
});
