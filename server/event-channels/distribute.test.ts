import { expect, it } from "vitest";

import { type Candidate, pickBot } from "./distribute.ts";

const bot = (id: string, more: Partial<Candidate> = {}): Candidate => ({ id, free: true, open: 0, lastAt: null, ...more });

it("gives a new subject to the free bot with the fewest open subjects", () => {
  expect(pickBot("least-busy", [bot("a", { open: 2 }), bot("b", { open: 1 }), bot("c", { open: 3 })])).toBe("b");
  expect(pickBot("least-busy", [bot("a", { open: 2 }), bot("b", { free: false }), bot("c", { open: 3 })])).toBe("a");
});

it("breaks a tie by who has waited longest, one that never had a subject first", () => {
  expect(pickBot("least-busy", [bot("a", { lastAt: 20 }), bot("b", { lastAt: 10 })])).toBe("b");
  expect(pickBot("least-busy", [bot("a", { lastAt: 20 }), bot("b", { lastAt: 10 }), bot("c")])).toBe("c");
  expect(pickBot("least-busy", [bot("a"), bot("b")])).toBe("a");
});

it("goes round the group whatever each one has open", () => {
  expect(pickBot("round-robin", [bot("a", { lastAt: 20 }), bot("b", { lastAt: 10, open: 9 })])).toBe("b");
});

it("picks nobody when no bot is free, or there is none", () => {
  for (const how of ["least-busy", "round-robin"] as const) {
    expect(pickBot(how, [bot("a", { free: false }), bot("b", { free: false })])).toBeNull();
    expect(pickBot(how, [])).toBeNull();
  }
});
