import { describe, expect, it, vi } from "vitest";

import { compareWaiting, noteWorkWaiting, onWorkWaiting, WAIT_BECOMES_URGENT_MS, type Waiting } from "./waiting-order.ts";

const now = 10 * WAIT_BECOMES_URGENT_MS;
const minute = 60_000;
const order = (...waits: Waiting[]) => waits.sort((a, b) => compareWaiting(a, b, now)).map((wait) => wait.id);

describe("the order work waits for a place in", () => {
  it("takes urgent work first, then the nearest deadline, then the oldest", () => {
    expect(order(
      { id: "young", since: now - minute },
      { id: "old", since: now - 5 * minute },
      { id: "due-later", dueAt: now + 9 * minute, since: now - 6 * minute },
      { id: "due-soon", dueAt: now + minute, since: now },
      { id: "urgent", urgent: true, since: now },
    )).toEqual(["urgent", "due-soon", "due-later", "old", "young"]);
  });

  it("counts work that waited more than an hour as urgent, so a stream of urgent work never leaves it behind", () => {
    const waited = { id: "waited", since: now - WAIT_BECOMES_URGENT_MS - 1 };
    expect(order({ id: "due", dueAt: now, since: now - minute }, waited)).toEqual(["waited", "due"]);
    expect(order({ id: "urgent", urgent: true, since: now }, { id: "urgent-due", urgent: true, dueAt: now + minute, since: now }, waited)[0]).toBe("waited");
    expect(order({ id: "due", dueAt: now, since: now - minute }, { id: "an-hour", since: now - WAIT_BECOMES_URGENT_MS })).toEqual(["due", "an-hour"]);
  });

  it("settles a tie by the id", () => {
    expect(order({ id: "b", since: 1 }, { id: "a", since: 1 })).toEqual(["a", "b"]);
    expect(compareWaiting({ id: "a", since: 1 }, { id: "a", since: 1 }, now)).toBe(0);
  });
});

describe("the notice that work waits for a place", () => {
  it("is told once per piece of work, however often the line is looked at again", () => {
    const heard = vi.fn();
    const off = onWorkWaiting(heard);
    for (let pass = 0; pass < 3; pass++) noteWorkWaiting("order-one", { thread: "t1", line: null });
    noteWorkWaiting("order-two", { thread: "t1", line: "line-a" });
    expect(heard.mock.calls).toEqual([[{ thread: "t1", line: null }], [{ thread: "t1", line: "line-a" }]]);
    off();
    noteWorkWaiting("order-three", { thread: "t1", line: null });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("keeps the queue working when a listener throws", () => {
    const off = onWorkWaiting(() => { throw new Error("no"); });
    const heard = vi.fn(), offHeard = onWorkWaiting(heard);
    expect(() => noteWorkWaiting("order-four", { thread: "t1", line: null })).not.toThrow();
    expect(heard).toHaveBeenCalledTimes(1);
    off(); offHeard();
  });
});
