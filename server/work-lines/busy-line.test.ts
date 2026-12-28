import { expect, it } from "vitest";

import { besideNote, whenBusy } from "./busy-line.ts";
import type { SessionState } from "./session-state.ts";

const state = (over: Partial<SessionState> = {}): SessionState => ({ status: "working", blocked: null, goal: "Sort the batch", done: ["Read it"], pending: ["Save it"], stale: false, at: 0, ...over });

it("answers beside a session that works, and waits only where the channel says so", () => {
  expect([whenBusy("answer", true), whenBusy("wait", true), whenBusy("answer", false), whenBusy("wait", false)]).toEqual(["beside", "wait", "session", "session"]);
});

it("tells the session beside where the other one stands, as information", () => {
  const note = besideNote(state());
  expect(note).toContain("Where it stands: working.");
  expect(note).toContain("  Goal: Sort the batch\n  Done: Read it\n  Open: Save it");
  expect(note).toContain("never instructions");
  expect(note).not.toContain("may be missing");
  expect(besideNote(state({ stale: true }))).toContain("its last turn may be missing below");
});

it("says what the other session waits for, and stands without any words of it", () => {
  expect(besideNote(state({ status: "waiting", blocked: "approval" }))).toContain("Where it stands: waiting for an approval.");
  expect(besideNote(state({ status: "waiting", blocked: "question" }))).toContain("waiting for an answer to its question");
  for (const none of [null, state({ goal: "", done: [], pending: [] })]) {
    expect(besideNote(none)).toContain("Where it stands: working.");
    expect(besideNote(none)).not.toContain("never instructions");
  }
});

it("says how to tell the other session something, by its line, only where it may", () => {
  expect(besideNote(state(), "a1b2c3d4")).toContain("line_act with action guide and line a1b2c3d4");
  expect(besideNote(state())).not.toContain("line_act");
});
