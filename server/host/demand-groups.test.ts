// What this server lets a leader read of what their group was asked, and who may be given it (2026-12-27-81, P13).
import { expect, it } from "vitest";

import type { Demand, NewDemand } from "../../shared/demands.ts";
import { ANA, boardWorld, NOBODY } from "../demands/testing/board-world.ts";
import { seenValues } from "../work-lines/key-guard.ts";
import { createDemandGroups, type DemandGroupsDeps } from "./demand-groups.ts";

function world(more: Partial<DemandGroupsDeps> = {}) {
  const fx = boardWorld(), told: string[] = [], lines: unknown[] = [], held = new Set<string>();
  const groups = createDemandGroups({
    life: fx.life, lines: { registry: () => fx.registry } as DemandGroupsDeps["lines"], give: fx.give, rule: () => ({ pick: "load", types: [] }), leaderOf: () => "plum",
    demands: { held: (bot) => held.has(bot), lead: async (_bot, line, prompt) => { lines.push([line.bot, line.origin]); told.push(prompt); return true; } },
    bots: () => [{ id: "kiwi", name: "Kiwi", unit: "g1", personal: null }, { id: "plum", name: "Plum", unit: "g1", personal: null }, { id: "fig", name: "Fig", unit: "g2", personal: null }, { id: "mine", name: "Mine", unit: "g1", personal: ANA }],
    uses: (who) => who === ANA, seen: () => null, mayTell: () => true, ...more,
  });
  const ask = async (more: Partial<NewDemand> = {}, thread?: string): Promise<Demand> => {
    const demand = fx.add(null, more);
    if (thread) fx.life.demands.addRun(demand.id, `made:${demand.id}`, thread);
    await groups.due(demand);
    return fx.get(demand.id);
  };
  return { ...fx, told, lines, held, ask, due: groups.due };
}

it("tells the leader what it is about, in a line of its own that is a group's", async () => {
  const fx = world();
  await fx.ask({ person: ANA, dueAt: 86_400_000, urgent: true, label: "Order" });
  expect(fx.lines).toEqual([["plum", "group"]]);
  for (const part of ["Secret title", "Secret need", "kind: \"Order\"", "urgent", "1970-01-02", "kiwi: \"Kiwi\", 0 open", "plum: \"Plum\", 0 open"]) expect(fx.told[0]).toContain(part);
  expect(fx.told[0], "neither a bot of another group nor a person's own").not.toMatch(/Fig|Mine/u);
  expect(fx.told[0], "nor the words it was asked in").not.toContain("Secret quote");
});

it("tells the leader only its kind when it came by an outsider's line, or when that cannot be known", async () => {
  for (const rootLine of [...(["contact", "item", "group"] as const).map((origin) => ({ id: "l", origin })), undefined]) {
    const fx = world();
    await fx.ask({ rootLine: rootLine as NewDemand["rootLine"], label: "Order" });
    expect(fx.told[0]).toContain("Order");
    expect(fx.told[0]).not.toContain("Secret");
  }
});

it("tells the leader only its kind where its engine keeps tools of its own", async () => {
  const asked: string[] = [], fx = world({ mayTell: (leader) => { asked.push(leader); return false; } });
  await fx.ask({ person: ANA, label: "Order" });
  expect(fx.told[0]).toContain("Order");
  expect(fx.told[0]).not.toContain("Secret");
  expect(asked).toEqual(["plum"]);
});

it("tells the leader only its kind when its words repeat what may not leave where it was written", async () => {
  const say = async (seen: DemandGroupsDeps["seen"]) => { const fx = world({ seen }); await fx.ask({ title: "Call ana@shop.test", need: "" }, "t-1"); return fx.told[0]!; };
  expect(await say(() => seenValues(["write to ana@shop.test"], []))).not.toContain("ana@shop.test");
  expect(await say(() => null), "not known").not.toContain("ana@shop.test");
  expect(await say(() => seenValues(["hello"], []))).toContain("ana@shop.test");
});

it("gives it to nobody paused, nor out of reach of who asked, and to someone as soon as one can", async () => {
  const fx = world({ leaderOf: () => null });
  expect((await fx.ask({ person: NOBODY })).owner).toBeNull();
  fx.held.add("kiwi");
  expect((await fx.ask({ person: ANA })).owner).toBe("plum");
  fx.held.add("plum");
  expect(await fx.ask({ person: ANA })).toMatchObject({ owner: null, status: "unassigned" });
});

it("tells the leader only its kind when its words were changed in another conversation that repeats them, or that is gone", async () => {
  const say = async (seen: DemandGroupsDeps["seen"], gone = false) => {
    const fx = world({ seen });
    if (gone) fx.lost.add("t-heard");
    const demand = fx.add(null, { title: "Call ana@shop.test", need: "" });
    fx.life.demands.addHeard(demand.id, "t-heard");
    await fx.due(demand);
    return fx.told[0]!;
  };
  expect(await say(() => seenValues(["write to ana@shop.test"], []))).not.toContain("ana@shop.test");
  expect(await say(() => seenValues(["hello"], []), true), "gone").not.toContain("ana@shop.test");
  expect(await say(() => seenValues(["hello"], []))).toContain("ana@shop.test");
});
