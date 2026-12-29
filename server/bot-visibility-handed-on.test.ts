// Who reads the work one bot handed on to another from a line (2026-12-27-81): whoever reads both, and nobody more.
import { expect, it } from "vitest";

import { subjectAudience } from "./audience.ts";
import { type ThreadAudiences, VisibleSet } from "./bot-visibility.ts";

const BOB = "bob@example.test", EVA = "eva@example.test";
const bots = [
  { id: "kiwi", threadId: "t-kiwi", visibility: { people: [BOB] }, tasks: [{ threadId: "event" }] },
  { id: "mango", threadId: "t-mango", visibility: { people: [BOB, EVA] }, tasks: [{ threadId: "work" }, { threadId: "own" }, { threadId: "helped" }] },
];
const LINE: Record<string, string> = { event: "a", work: "b", own: "b", helped: "c" }, ROOT: Record<string, string> = { work: "a", helped: "contact" };
const audiences: ThreadAudiences = {
  person: null, of: (id) => (LINE[id] ? subjectAudience(LINE[id]) : undefined), source: (id) => (ROOT[id] ? subjectAudience(ROOT[id]) : undefined),
  roots: (line) => ({ b: ["a"], c: ["contact"] })[line] ?? [],
  subjectBot: (line) => ({ a: "kiwi", b: "mango", c: "mango", contact: "kiwi" })[line], subjectOrigin: (line) => (({ a: "item", b: "item", c: "group", contact: "contact" }) as const)[line as "a"],
};
const set = (email: string) => new VisibleSet(bots as never, [], { kind: "member", email }, undefined, audiences);

it("takes reading the bot that got it and the one it came from", () => {
  expect(["event", "work", "own", "helped"].map((id) => set(BOB).thread(id)), "who uses both").toEqual([true, true, true, false]);
  expect(["event", "work", "own", "helped"].map((id) => set(EVA).thread(id)), "who uses the one that got it alone").toEqual([false, false, true, false]);
});

it("keeps what the line remembers of it to the same people", () => {
  expect([set(BOB), set(EVA)].map((one) => one.seesAudience("mango", subjectAudience("b")))).toEqual([true, false]);
  expect(set(EVA).seesAudience("mango", subjectAudience("b"), false), "some of the line is hers to read").toBe(true);
});
