// What a bot's demands come to (2026-12-27-81, P10): by kind and by where each stands, with the cost of its executions as
// the usage ledger has it, and nothing of what any is about.
import { expect, it } from "vitest";

import { boardWorld } from "./testing/board-world.ts";

const NONE = { demands: 0, turns: 0, durationMs: 0, costUsd: null, unpriced: 0 };

it("counts by kind and by where each stands, how long the ended ones took, and no other bot's", () => {
  const fx = boardWorld();
  fx.clock.now = 5_000;
  const ended = fx.add("item"), old = fx.add("item", { label: "Refund" });
  fx.add("item", { status: "stalled", reason: "failure", nextCheckAt: null });
  fx.add("ana"); fx.add("plum"); fx.add(null);
  const end = (id: string, status: "done" | "cancelled") => { fx.life.demands.update(id, 1, { status, nextCheckAt: null }, { kind: "closed", at: fx.clock.now, by: { kind: "server" } }); };
  fx.clock.now = 6_000; end(old.id, "cancelled");
  fx.clock.now = 8_000; end(ended.id, "done");
  const counts = fx.countsOf("kiwi", 7_000);
  expect(counts).toEqual({
    since: 7_000,
    total: { ...NONE, demands: 3, durationMs: 3_000, statuses: [{ ...NONE, status: "active", demands: 1 }, { ...NONE, status: "stalled", demands: 1 }, { ...NONE, status: "done", demands: 1, durationMs: 3_000 }] },
    kinds: [
      { ...NONE, label: "", demands: 1, statuses: [{ ...NONE, status: "active", demands: 1 }] },
      { ...NONE, label: "Order", demands: 2, durationMs: 3_000, statuses: [{ ...NONE, status: "stalled", demands: 1 }, { ...NONE, status: "done", demands: 1, durationMs: 3_000 }] },
    ],
  });
  expect(JSON.stringify(counts)).not.toContain("Secret");
  expect(fx.countsOf("lime", 0)).toEqual({ since: 0, total: { ...NONE, statuses: [] }, kinds: [] });
});

it("gives a turn's cost to the demand it was for, though others went on in the same conversation", () => {
  const fx = boardWorld();
  fx.registry.startSession({ bot: "kiwi", origin: "item", source: "c1", ref: null, label: "Order" }, "t1");
  const at = (now: number) => { fx.clock.now = now; };
  at(1_000); fx.spend("t1", 9);
  const first = fx.run("t1", { id: "r1", rootId: "r1" });
  at(1_100); fx.spend("t1", 0.1);
  at(1_200); first.again();
  at(1_300); fx.spend("t1", 0.2); fx.spend("t1", null); fx.spend("t1", 5, "plum"); fx.spend("elsewhere", 5);
  first.end();
  at(1_400); const second = fx.run("t1", { id: "r2", rootId: "r2", brief: "Another", origin: { kind: "person", source: "chat", ref: "t1", quote: "Another" } });
  at(1_500); fx.spend("t1", 1);
  expect(first.demand.id).not.toBe(second.demand.id);
  const spentOn = (status: string, since = 1_001) => { const { turns, costUsd, unpriced } = fx.countsOf("kiwi", since).total.statuses.find((one) => one.status === status)!; return { turns, costUsd, unpriced }; };
  const closed = fx.get(first.demand.id).status;
  expect(spentOn(closed)).toEqual({ turns: 3, costUsd: 0.3, unpriced: 1 });
  expect(spentOn("active")).toEqual({ turns: 1, costUsd: 1, unpriced: 0 });
  expect(spentOn(closed, 1_250), "from then on").toEqual({ turns: 2, costUsd: 0.2, unpriced: 1 });
  expect(fx.countsOf("kiwi", 1_001).total).toMatchObject({ turns: 4, costUsd: 1.3, unpriced: 1 });
});

it("keeps a turn booked only after the next one began with the demand it was for", () => {
  const fx = boardWorld(), at = (now: number) => { fx.clock.now = now; };
  fx.registry.startSession({ bot: "kiwi", origin: "item", source: "c1", ref: null, label: "Order" }, "t1");
  at(1_000); const first = fx.run("t1", { id: "r1", rootId: "r1" }); first.end();
  at(1_100); fx.run("t1", { id: "r2", rootId: "r2", brief: "Another", origin: { kind: "person", source: "chat", ref: "t1", quote: "Another" } });
  at(1_110); fx.spend("t1", 2, "kiwi", 1_010);
  const { statuses } = fx.countsOf("kiwi", 0).total;
  expect(statuses.map(({ status, costUsd }) => [status, costUsd])).toEqual([["active", null], [fx.get(first.demand.id).status, 2]]);
});

it("counts once in each sum a turn that was for two of them", () => {
  const fx = boardWorld(), { demand } = fx.run("t1");
  const other = fx.add("ana", { label: "Lead" });
  fx.life.demands.addRun(other.id, "r-t1", "t1");
  fx.clock.now += 10; fx.spend("t1", 2);
  const { total, kinds } = fx.countsOf("kiwi", 0);
  expect(total).toMatchObject({ demands: 2, turns: 1, costUsd: 2, statuses: [{ status: "active", demands: 2, turns: 1, costUsd: 2 }] });
  expect(kinds.map(({ label, costUsd }) => [label, costUsd])).toEqual([[demand.label, 2], ["Lead", 2]]);
});
