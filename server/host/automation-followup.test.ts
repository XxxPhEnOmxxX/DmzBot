// What the bot's trigger_info says of unattended work (2026-12-14-28): what was refused and what waits, never a
// conversation, and what is acted on only to the responsible.
import { describe, expect, it } from "vitest";

import type { RoutineRun } from "../routines.ts";
import { followUpCounts, followUpOf, ownResults } from "./automation-followup.ts";
import type { WorkLine } from "./automation-log.ts";
import type { PendingAction } from "./mandate-store.ts";

const ANA = "p_ana", MARCOS = "p_marcos";
const line = (type: WorkLine["type"], at: number, more: Partial<WorkLine> = {}): WorkLine =>
  ({ at, type, subject: { kind: "routine", id: "r1" }, threadId: "t-secret", cls: "delete", tool: "remove_row", reason: "outside-mandate", needsAttention: true, count: 2, ...more });
const pending: PendingAction = {
  id: "p1", botId: "bot", threadId: "t-secret", generation: "g", cls: "send-pay", tool: "send_mail", target: "boss@example.com",
  subject: { kind: "routine", id: "r1" }, responsible: MARCOS, reason: "outside-mandate", state: "waiting", at: 1_000, expiresAt: 61_000,
};
const records = { events: [line("mandate-refused", 3_000), line("mandate-answered", 4_000), line("gate-refused", 2_000, { tool: "POST /api/internal/x" }), line("mandate-refused", 9_000, { subject: { kind: "routine", id: "r2" } })], pendings: [pending, { ...pending, id: "p0", state: "refused" as const }] };

describe("followUpOf", () => {
  it("gives the refusals newest first and what waits, with the target to its responsible", () => {
    expect(followUpOf("r1", MARCOS, records)).toEqual({
      waiting: [{ what: "send-pay", tool: "send_mail", reason: "outside-mandate", since: "1970-01-01T00:00:01.000Z", until: "1970-01-01T00:01:01.000Z", yours: true, target: "boss@example.com" }],
      refused: [
        { what: "delete", tool: "remove_row", reason: "outside-mandate", at: "1970-01-01T00:00:03.000Z", times: 2 },
        { what: "delete", reason: "outside-mandate", at: "1970-01-01T00:00:02.000Z", times: 2 },
      ],
    });
  });

  it("names the agent a refused request was for", () => {
    const asked = line("mandate-refused", 3_000, { cls: undefined, tool: "coordinate_bots", source: "Stock" });
    expect(followUpOf("r1", MARCOS, { ...records, events: [asked] })!.refused[0]).toMatchObject({ tool: "coordinate_bots", to: "Stock" });
  });

  it("names a wait by id only to its responsible, in a turn that may answer it", () => {
    expect(followUpOf("r1", MARCOS, records)!.waiting[0]).not.toHaveProperty("id");
    expect(followUpOf("r1", MARCOS, { ...records, answerable: true })!.waiting[0]).toMatchObject({ id: "p1" });
    expect(followUpOf("r1", ANA, { ...records, answerable: true })!.waiting[0]).not.toHaveProperty("id");
  });

  it("keeps the target and the conversation from anyone else", () => {
    const out = followUpOf("r1", ANA, records)!;
    expect(out.waiting[0]).toMatchObject({ yours: false });
    expect(JSON.stringify(out)).not.toMatch(/t-secret|boss@/);
  });

  it("is nothing when nothing waits or was refused", () => {
    expect(followUpOf("r3", MARCOS, records)).toBeNull();
  });
});

// Who only sees the automation in summary (2026-12-13-10 F6): the two counts and nothing else.
describe("followUpCounts", () => {
  it("counts what waits and every refusal, and says no more", () => {
    expect(followUpCounts("r1", records)).toEqual({ waiting: 1, refused: 4 });
  });
});

// The results its author can't open (Q758).
describe("ownResults", () => {
  const run = (id: string, more: Partial<RoutineRun> = {}): RoutineRun => ({
    id, routineId: "r1", routineName: "Digest", createdBy: MARCOS, target: "bot", botId: "bot", runOn: "computer",
    scheduledFor: 1_000, status: "completed", manual: false, output: `answer ${id}`, createdAt: 1_000, ...more,
  });
  const unseen = () => false;

  it("gives the newest first, up to the page size, and only the ones the lists do not show", () => {
    const runs = [run("a"), run("b", { scheduledFor: 3_000, finishedAt: 4_000 }), run("seen", { scheduledFor: 9_000 }), run("c", { scheduledFor: 2_000 }), run("other", { routineId: "r2" })];
    const out = ownResults("r1", MARCOS, runs, (one) => one.id === "seen", 2, 100);
    expect(out).toEqual([{ id: "b", at: 4_000, status: "completed", answer: "answer b" }, { id: "c", at: 2_000, status: "completed", answer: "answer c" }]);
  });

  it("leaves out what ran for the author before someone took it over", () => {
    expect(ownResults("r1", ANA, [run("before")], unseen, 20, 100)).toEqual([]);
  });

  it("never carries an error, or what a run that did not finish had said", () => {
    const out = ownResults("r1", MARCOS, [run("f", { status: "failed", output: "half an answer", error: "ENGINE-ERROR", attention: "ASKING" })], unseen, 20, 100);
    expect(out).toEqual([{ id: "f", at: 1_000, status: "failed" }]);
  });

  it("masks a secret the answer repeats, and cuts it to size", () => {
    const secret = `sk-ant-api03-${"Z".repeat(60)}`;
    const [one] = ownResults("r1", MARCOS, [run("s", { output: `the key is ${secret}` })], unseen, 20, 100);
    expect(one!.answer).not.toContain("ZZZZZZ");
    expect(ownResults("r1", MARCOS, [run("long", { output: "x".repeat(500) })], unseen, 20, 100)[0]!.answer).toHaveLength(100);
  });
});
