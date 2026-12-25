import { expect, it } from "vitest";

import { createCardNames } from "./card-names.ts";

const names = createCardNames({ unit: () => null,
  bot: (id) => ({ ana: { name: "Ana", open: false }, bia: { name: "Bia", open: true } } as Record<string, { name: string; open: boolean }>)[id] ?? null,
  team: (key) => (key === "sales" ? { name: "Sales", open: false } : null),
});

it("names who is in a slot, and what is gone by its id", () => {
  expect([names.who({ bots: ["ana", "bia"] }), names.who({ team: "sales" }), names.who({ bots: ["ghost"] }), names.who({ team: "old" }), names.who(undefined)]).toEqual(["Ana, Bia", "Sales", "ghost", "old", "–"]);
});

it("never promises a narrower readership than it knows of", () => {
  expect([{ bots: ["ana"] }, { team: "sales" }].map(names.openToAll)).toEqual([false, false]);
  expect([{ bots: ["ana", "bia"] }, { bots: ["ghost"] }, { team: "old" }, { bots: [] }, undefined].map(names.openToAll)).toEqual([true, true, true, true, true]);
});
