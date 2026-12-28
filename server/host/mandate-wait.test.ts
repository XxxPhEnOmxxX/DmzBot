// What happens once the responsible answered, or did not (ADR 0021): the run that waited goes on, once.
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PendingAction } from "./mandate-store.ts";
import { createMandateWait, type MandateWaitDeps } from "./mandate-wait.ts";

afterEach(() => { vi.useRealTimers(); });

const pending = (id: string, state: PendingAction["state"] = "allowed", more: Partial<PendingAction> = {}): PendingAction => ({
  id, botId: "bot", threadId: "t1", generation: "g", cls: "write", tool: "memory_log", subject: { kind: "routine", id: "r1" }, responsible: "p", runId: "run1",
  reason: "outside-mandate", state, at: 0, expiresAt: 1, ...more,
});

function setup(list: PendingAction[], over: Partial<MandateWaitDeps> = {}) {
  const run = { status: "waiting", botId: "bot", threadId: "t1" };
  const resumed: string[] = [], dropped: string[] = [];
  let heard: (() => void) | undefined;
  const deps: MandateWaitDeps = {
    mandates: {
      pendings: () => list,
      told: (id) => { list.find((one) => one.id === id)!.told = true; },
      drop: (id) => { dropped.push(id); list.find((one) => one.id === id)!.told = true; },
      onSettled: (listener) => { heard = () => listener(list[0]!); },
    },
    run: () => run,
    busy: () => false,
    resume: async (_botId, _threadId, text) => { resumed.push(text); },
    ...over,
  };
  return { wait: createMandateWait(deps), run, resumed, dropped, settle: () => heard!() };
}
const settled = async () => { await vi.waitFor(() => Promise.resolve()); await new Promise((resolve) => setTimeout(resolve, 5)); };

describe("the continuation of a run that waited", () => {
  it("tells the bot what was allowed, refused and unanswered in one turn, and only once", async () => {
    const f = setup([pending("a"), pending("b", "refused", { tool: "send_mail", target: "to: a@b.test" }), pending("c", "expired", { tool: "delete_trigger" })]);
    f.settle();
    await settled();
    await f.wait.sweep();
    expect(f.resumed).toHaveLength(1);
    expect(f.resumed[0]).toContain("allowed memory_log");
    expect(f.resumed[0]).toContain("said no to send_mail (to: a@b.test)");
    expect(f.resumed[0]).toContain("Nobody answered about delete_trigger");
    expect(f.resumed[0]).toContain("with only what was allowed");
  });

  // The line is all the bot reads about the yes: the label is shortened, and a call made from it is another action.
  it("sends an allowed call back to the arguments of the call that waited, never to the label", async () => {
    const f = setup([pending("a", "allowed", { tool: "publish_page", target: "path: /data/zz-vali…; title: T" }), pending("b", "allowed", { tool: "memory_log" })]);
    await f.wait.sweep();
    const [page, note] = f.resumed[0]!.split("\n");
    expect(page).toBe("The person responsible allowed publish_page (label, shortened, not its arguments: path: /data/zz-vali…; title: T). Call it again now with exactly the arguments of your call that waited, each one in full; it goes through once.");
    expect(note).toBe("The person responsible allowed memory_log. Call it again now with exactly the arguments of your call that waited, each one in full; it goes through once.");
  });

  it("waits while another question of the run is open, while its turn runs, and while the engine is held", async () => {
    const open = setup([pending("a"), pending("b", "waiting")]);
    await open.wait.sweep();
    let busy = true;
    const working = setup([pending("a")], { busy: () => busy });
    await working.wait.sweep();
    const held = setup([pending("a")]);
    const release = held.wait.claim("a");
    await held.wait.sweep();
    expect([open.resumed, working.resumed, held.resumed]).toEqual([[], [], []]);
    busy = false;
    await working.wait.sweep();
    release();
    await held.wait.sweep();
    expect([working.resumed.length, held.resumed.length]).toEqual([1, 1]);
  });

  it("drops the questions of a run that ended, and leaves one that will start again", async () => {
    const ended = setup([pending("a", "waiting")]);
    ended.run.status = "cancelled";
    await ended.wait.sweep();
    expect(ended.dropped).toEqual(["a"]);
    const again = setup([pending("a")]);
    again.run.status = "queued";
    await again.wait.sweep();
    expect([again.dropped, again.resumed]).toEqual([[], []]);
  });

  it("keeps the answer when the turn cannot start, and tries again", async () => {
    vi.useFakeTimers();
    let fail = true;
    const resumed: string[] = [];
    const list = [pending("a")];
    const f = setup(list, { resume: async (_botId, _threadId, text) => { if (fail) throw new Error("the bot is paused"); resumed.push(text); } });
    await f.wait.sweep();
    expect(list[0]!.told).toBeUndefined();
    fail = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(resumed).toHaveLength(1);
    expect(list[0]!.told).toBe(true);
  });

  it("starts one turn when two sweeps cross", async () => {
    const f = setup([pending("a")]);
    await Promise.all([f.wait.sweep(), f.wait.sweep()]);
    expect(f.resumed).toHaveLength(1);
  });

  it("says nothing about a public page's wait, which holds no run", async () => {
    const f = setup([pending("a", "allowed", { page: { pageId: "p", requestId: "r" } })]);
    await f.wait.sweep();
    expect(f.resumed).toEqual([]);
  });

  it("holds a run that waits", () => {
    const list = [pending("a", "waiting")];
    const f = setup(list);
    expect(f.wait.holds({ id: "run1" })).toBe(true);
    list[0]!.told = true;
    expect(f.wait.holds({ id: "run1" })).toBe(false);
    expect(f.wait.holds({ id: "other" })).toBe(false);
  });
});
