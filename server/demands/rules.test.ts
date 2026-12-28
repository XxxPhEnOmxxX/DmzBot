import { describe, expect, it } from "vitest";

import { DEMAND_LIMITS, type Demand, type DemandPatch } from "../../shared/demands.ts";
import { afterTurn, byUrgency, close, isQuiet, type TurnEnd } from "./rules.ts";
import { demandProblems } from "./store.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const NOW = 1_000 * DAY;

const demand = (patch: Partial<Demand> = {}): Demand => ({
  id: "dorder2222", line: "line-1", owner: "clerk", unit: null, requester: { kind: "person", ref: "ana" },
  origin: { kind: "person", source: "chat" }, owes: "bot", person: null, title: "Send the July order", need: "the price", label: "",
  status: "active", reason: null, urgent: false, dueAt: null, nextCheckAt: NOW, asked: 0, askedAt: null, idleWakes: 0,
  quote: "", evidence: "", version: 1, createdAt: NOW - HOUR, updatedAt: NOW - HOUR, closedAt: null, ...patch,
});
/** The demand once the store has written the patch; what the store would refuse fails here. */
const apply = (d: Demand, patch: DemandPatch): Demand => {
  const status = patch.status ?? d.status;
  const closed = status === "done" || status === "unconfirmed" || status === "cancelled";
  const next = { ...d, ...patch, version: d.version + 1, closedAt: closed ? NOW : null };
  expect(demandProblems(next)).toEqual([]);
  return next;
};
const ended = (d: Demand, end: TurnEnd): Demand => apply(d, afterTurn(d, end, NOW));

const waitsForPerson = demand({ status: "waiting", owes: "person", person: "ana", reason: "question", asked: 1, askedAt: NOW - DAY });
const waitsForPart = demand({ status: "waiting", reason: "depends" });
const refusedOnce = demand({ status: "authorization", owes: "person", person: "ana" });

describe("the end of a turn", () => {
  it("closes in silence what was answered with nothing left", () => {
    expect(ended(demand(), { kind: "answered" })).toMatchObject({ status: "done", nextCheckAt: null, reason: null, evidence: "" });
  });

  it("waits for the person when a question or a card is open, and counts it", () => {
    expect(ended(demand(), { kind: "asked" })).toMatchObject({ status: "waiting", owes: "person", person: "ana", reason: "question",
      asked: 1, askedAt: NOW, nextCheckAt: NOW + DAY });
    expect(ended(waitsForPerson, { kind: "asked" })).toMatchObject({ status: "waiting", owes: "person", asked: 2, askedAt: NOW });
  });

  it("asks the person who answers for it before the one who requested it", () => {
    const routine = demand({ requester: { kind: "routine", ref: "nightly" }, person: "bia" });
    expect(ended(routine, { kind: "asked" })).toMatchObject({ owes: "person", person: "bia" });
    expect(ended(demand({ person: "bia" }), { kind: "asked" })).toMatchObject({ owes: "person", person: "bia" });
  });

  it("waits for someone outside when the question has no known person", () => {
    const outside = demand({ requester: { kind: "outside", ref: "contact-1" } });
    expect(ended(outside, { kind: "asked" })).toMatchObject({ status: "waiting", owes: "outside", person: null, reason: "question" });
    expect(ended(outside, { kind: "answered", declared: { owes: "person" } })).toMatchObject({ status: "waiting", owes: "outside" });
  });

  it("waits for the child when the work was handed on", () => {
    expect(ended(demand(), { kind: "handed-on" })).toMatchObject({ status: "waiting", owes: "bot", reason: "depends", nextCheckAt: NOW + DAY });
  });

  it("follows the step and the date the bot declared", () => {
    expect(ended(demand(), { kind: "answered", declared: { owes: "bot", need: "confirm the stock", checkAt: NOW + 3 * HOUR } }))
      .toMatchObject({ status: "active", owes: "bot", need: "confirm the stock", nextCheckAt: NOW + 3 * HOUR });
    expect(ended(demand(), { kind: "answered", declared: { owes: "person", checkAt: NOW + 2 * DAY } }))
      .toMatchObject({ status: "waiting", owes: "person", person: "ana", need: "the price", nextCheckAt: NOW + 2 * DAY });
    expect(ended(demand(), { kind: "answered", declared: { owes: "outside" } }))
      .toMatchObject({ status: "waiting", owes: "outside", nextCheckAt: NOW + DAY });
    expect(ended(demand(), { kind: "asked", declared: { owes: "person", need: "the size", checkAt: NOW + HOUR } }))
      .toMatchObject({ status: "waiting", owes: "person", reason: "question", need: "the size", nextCheckAt: NOW + HOUR });
  });

  it("counts as a question what the bot says the person owes, and a yes that is waited for", () => {
    expect(ended(demand(), { kind: "answered", declared: { owes: "person" } })).toMatchObject({ reason: "question", asked: 1, askedAt: NOW });
    expect(ended(demand(), { kind: "refused" })).toMatchObject({ asked: 1, askedAt: NOW });
    expect(ended(demand(), { kind: "answered", declared: { owes: "outside" } })).toMatchObject({ reason: null, asked: 0 });
  });

  it("takes a declared date that already passed as no date, and cuts what is too long", () => {
    const next = ended(demand(), { kind: "answered", declared: { owes: "bot", need: "x".repeat(DEMAND_LIMITS.need + 50), checkAt: NOW } });
    expect(next.nextCheckAt).toBe(NOW + DAY);
    expect(next.need).toHaveLength(DEMAND_LIMITS.need);
  });

  it("waits for authorization when the turn was refused", () => {
    expect(ended(demand(), { kind: "refused" })).toMatchObject({ status: "authorization", owes: "person", person: "ana", nextCheckAt: NOW + DAY });
    const nobody = demand({ requester: { kind: "outside", ref: "contact-1" } });
    expect(ended(nobody, { kind: "refused" })).toMatchObject({ status: "stalled", reason: "failure", nextCheckAt: null });
  });

  it("stays active while the session still has something pending", () => {
    expect(ended(demand(), { kind: "answered", pending: true })).toMatchObject({ status: "active", owes: "bot", nextCheckAt: NOW + DAY });
  });

  it("checks again after a failure, stalls at the second in a row, and a good turn between them starts over", () => {
    const once = ended(demand(), { kind: "failed" });
    expect(once).toMatchObject({ status: "active", owes: "bot", reason: "failure", nextCheckAt: NOW + DAY });
    expect(ended(once, { kind: "failed" })).toMatchObject({ status: "stalled", reason: "failure", nextCheckAt: null });
    const good = ended(once, { kind: "answered", pending: true });
    expect(good.reason).toBeNull();
    expect(ended(good, { kind: "failed" })).toMatchObject({ status: "active", reason: "failure" });
  });

  it.each([["a person", waitsForPerson], ["a part", waitsForPart], ["an authorization", refusedOnce]])(
    "does not close, nor forget, a wait for %s because the bot answered", (_name, waiting) => {
      expect(ended(waiting, { kind: "answered" })).toEqual({ ...waiting, version: 2, nextCheckAt: NOW + DAY });
    });

  it("keeps who owes the step through a failure, and why once a turn goes well", () => {
    const failed = ended(waitsForPerson, { kind: "failed" });
    expect(failed).toMatchObject({ status: "waiting", owes: "person", person: "ana", reason: "failure" });
    expect(ended(failed, { kind: "answered" })).toMatchObject({ status: "waiting", owes: "person", reason: "question" });
    expect(ended(ended(waitsForPart, { kind: "failed" }), { kind: "answered" })).toMatchObject({ status: "waiting", reason: "depends" });
  });

  it.each(["answered", "asked", "handed-on", "refused", "failed"] as const)("leaves a closed, a stalled and an unassigned demand as they are when %s", kind => {
    const closed = demand({ status: "done", nextCheckAt: null, closedAt: NOW });
    const stalled = demand({ status: "stalled", reason: "limit", nextCheckAt: null });
    const unassigned = demand({ status: "unassigned", owner: null, line: null, unit: "sales" });
    expect(afterTurn(closed, { kind }, NOW)).toEqual({});
    expect(afterTurn(stalled, { kind }, NOW)).toEqual({});
    expect(afterTurn(unassigned, { kind }, NOW)).toEqual({ nextCheckAt: NOW + DAY });
  });
});

describe("closing", () => {
  const fromOutside = demand({ status: "waiting", owes: "outside" });
  it("is for who owes the step", () => {
    const owers = [["bot", demand()], ["person", waitsForPerson], ["outside", fromOutside]] as const;
    for (const [ower, owed] of owers) for (const by of ["bot", "person", "outside"] as const) {
      const answer = close(owed, by, "Order 88 sent");
      if (by === ower) expect(apply(owed, answer as DemandPatch)).toMatchObject({ status: "done", evidence: "Order 88 sent", nextCheckAt: null, reason: null });
      else expect(answer).toEqual({ refused: "not-yours" });
    }
    for (const [, owed] of owers) expect(close(owed, "server", "The flow ended")).toMatchObject({ status: "done" });
  });

  it("is unconfirmed without evidence, whoever closes", () => {
    for (const evidence of [undefined, "", "  \n"]) expect(close(demand(), "bot", evidence)).toMatchObject({ status: "unconfirmed", evidence: "" });
    expect(close(demand(), "server")).toMatchObject({ status: "unconfirmed" });
  });

  it("keeps short evidence", () => {
    expect((close(demand(), "bot", ` ${"x".repeat(500)} `) as DemandPatch).evidence).toHaveLength(DEMAND_LIMITS.evidence);
  });

  it("does not happen twice, and a group's demand is not one bot's to close", () => {
    expect(close(demand({ status: "done", nextCheckAt: null, closedAt: NOW }), "bot", "again")).toEqual({ refused: "closed" });
    expect(close(demand({ status: "unassigned", owner: null, line: null, unit: "sales" }), "bot", "done")).toEqual({ refused: "not-yours" });
  });

  it("may end a stalled demand", () => {
    expect(close(demand({ status: "stalled", reason: "limit", nextCheckAt: null }), "bot", "Order 88 sent")).toMatchObject({ status: "done", reason: null });
  });
});

describe("on the board", () => {
  it("hides only what closed in its own turn", () => {
    const atOnce = ended(demand(), { kind: "answered" });
    expect(isQuiet(atOnce)).toBe(true);
    expect(isQuiet(apply(demand(), close(demand(), "bot", "Order 88 sent") as DemandPatch))).toBe(true);
    expect(isQuiet(ended(ended(demand(), { kind: "failed" }), { kind: "answered" }))).toBe(false);
    expect(isQuiet(demand())).toBe(false);
    expect(isQuiet(demand({ status: "cancelled", version: 2, nextCheckAt: null, closedAt: NOW }))).toBe(false);
  });

  it("puts urgent before due, due before arrival", () => {
    const later = demand({ id: "later", createdAt: NOW + 5 });
    const first = demand({ id: "first", createdAt: NOW });
    const dueLate = demand({ id: "due-late", createdAt: NOW + 6, dueAt: NOW + 2 * DAY });
    const dueSoon = demand({ id: "due-soon", createdAt: NOW + 7, dueAt: NOW + DAY });
    const urgent = demand({ id: "urgent", createdAt: NOW + 8, urgent: true });
    const urgentDue = demand({ id: "urgent-due", createdAt: NOW + 9, urgent: true, dueAt: NOW + 9 * DAY });
    expect([later, first, dueLate, dueSoon, urgent, urgentDue].toSorted(byUrgency).map(d => d.id))
      .toEqual(["urgent-due", "urgent", "due-soon", "due-late", "first", "later"]);
  });
});
