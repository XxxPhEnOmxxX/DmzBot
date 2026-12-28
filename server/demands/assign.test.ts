// Who gets what was asked of a group (2026-12-27-81, P13).
import { describe, expect, it, vi } from "vitest";

import type { Demand } from "../../shared/demands.ts";
import { createGroupWork, type GroupMember, type GroupWorkDeps, pickMember } from "./assign.ts";
import { boardWorld } from "./testing/board-world.ts";

const member = (id: string, open = 0, lastAt: number | null = null): GroupMember => ({ id, name: id, open, lastAt });

describe("the group's own rule", () => {
  const bots = [member("a", 3, 10), member("b", 1, 30), member("c", 1, 20)];
  it("gives it to who has the least open, and between equals to who has waited longest", () => {
    expect(pickMember({ pick: "load", types: [] }, "", bots)).toBe("c");
  });
  it("gives it to who has waited longest, whatever they have open", () => {
    expect(pickMember({ pick: "order", types: [] }, "", bots)).toBe("a");
    expect(pickMember({ pick: "order", types: [] }, "", [...bots, member("d", 9)]), "never had any").toBe("d");
  });
  it("gives a kind to the bots named for it, by load, and nobody else gets it; a kind of no list goes by load", () => {
    const rule = { pick: "type" as const, types: [{ type: "Order", bots: ["a", "b"] }] };
    expect(pickMember(rule, "order", bots)).toBe("b");
    expect(pickMember(rule, "Order", [member("c")])).toBeNull();
    expect(pickMember(rule, "Return", bots)).toBe("c");
  });
  it("gives it to nobody when nobody can take it", () => { expect(pickMember({ pick: "load", types: [] }, "", [])).toBeNull(); });
});

describe("what a group was asked", () => {
  const setup = (more: Partial<GroupWorkDeps> = {}) => {
    const fx = boardWorld(), able = new Set(["kiwi", "plum"]), given: [string, string][] = []; let turns = 0;
    const wakeLeader = vi.fn(async (_leader: string, { id }: Demand) => { const run = `r-lead-${++turns}`; fx.life.wakes(run, [id]); fx.run("t-lead", { id: run, rootId: run }, "plum").end(); return true; });
    const deps: GroupWorkDeps = {
      demands: fx.life.demands, now: () => fx.clock.now, rule: () => ({ pick: "load", types: [] }), leaderOf: () => null,
      members: (demand) => ["kiwi", "plum"].filter((id) => able.has(id)).map((id) => ({ id, name: id, unit: demand.unit })), wakeLeader,
      give: (demand, bot) => { given.push([demand.id, bot]); fx.life.write.change(demand, { owner: bot, line: fx.lines[bot as "plum"] ?? fx.lines.ana, status: "active", nextCheckAt: fx.clock.now }, "assigned", { kind: "server" }); },
      ...more,
    };
    return { ...fx, able, given, wakeLeader, group: createGroupWork(deps) };
  };

  it("goes by the rule at once when the group has no leader", async () => {
    const fx = setup();
    fx.add("ana");
    const asked = fx.add(null);
    await fx.group.due(asked);
    expect(fx.given, "kiwi has one open").toEqual([[asked.id, "plum"]]);
    expect(fx.wakeLeader).not.toHaveBeenCalled();
  });

  it("is the leader's to give first, once; what they left goes by the rule at the next check", async () => {
    const fx = setup({ leaderOf: () => "plum" }), asked = fx.add(null);
    await fx.group.due(asked);
    expect(fx.wakeLeader.mock.calls.map(([leader, { id }, members]: any[]) => [leader, id, members.map((one: GroupMember) => one.id)])).toEqual([["plum", asked.id, ["kiwi", "plum"]]]);
    expect(fx.given).toEqual([]);
    expect(fx.get(asked.id)).toMatchObject({ status: "unassigned", owner: null, nextCheckAt: fx.clock.now + 24 * 3_600_000 });
    expect(fx.life.working(asked.id), "the leader's turn is no work on it").toBe(false);
    fx.clock.now += 24 * 3_600_000;
    await fx.group.due(fx.get(asked.id));
    expect(fx.wakeLeader).toHaveBeenCalledTimes(1);
    expect(fx.given).toHaveLength(1);
  });

  it("asks the leader again of one that was opened again", async () => {
    const fx = setup({ leaderOf: () => "plum" }), asked = fx.add(null);
    await fx.group.due(asked);
    fx.life.write.change(fx.get(asked.id), { nextCheckAt: fx.clock.now }, "reopened", { kind: "server" });
    await fx.group.due(fx.get(asked.id));
    expect(fx.wakeLeader).toHaveBeenCalledTimes(2);
  });

  it("goes by the rule when the leader cannot be woken, and waits when they are only busy", async () => {
    for (const [answer, given] of [[false, 1], [null, 0]] as const) {
      const fx = setup({ leaderOf: () => "plum", wakeLeader: async () => answer });
      await fx.group.due(fx.add(null));
      expect(fx.given).toHaveLength(given);
    }
  });

  it("stays with nobody while nobody can take it, still due, and goes as soon as someone can", async () => {
    const fx = setup({ leaderOf: () => "plum" }), asked = fx.add(null, { nextCheckAt: 1_000 });
    fx.able.clear();
    await fx.group.due(asked);
    expect([fx.given, fx.wakeLeader.mock.calls, fx.get(asked.id)]).toEqual([[], [], asked]);
    fx.able.add("kiwi");
    await fx.group.due(asked);
    expect(fx.wakeLeader).toHaveBeenCalledTimes(1);
  });
});
