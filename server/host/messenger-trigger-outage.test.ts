import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MessengerTrigger } from "../identity/messenger-triggers.ts";
import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import type { Outage } from "../messengers/supervisor.ts";
import { createTriggerEvents } from "../messengers/trigger-events.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createTriggerOutage } from "./messenger-trigger-outage.ts";

const closes: (() => unknown)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of closes.splice(0).toReversed()) await close(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-trigger-outage-"));
  closes.push(() => removeTempDir(dir));
  const triggers = [{ id: "a", channel: "one", kind: "down", enabled: true }, { id: "b", channel: "one", kind: "down", enabled: true }, { id: "off", channel: "one", kind: "down", enabled: false }, { id: "word", channel: "one", kind: "word", enabled: true }, { id: "c", channel: "two", kind: "down", enabled: true }] as MessengerTrigger[];
  const notice = { out: vi.fn<(channel: string, why: Outage) => void>(), over: vi.fn<(channel: string) => void>() }, changed = vi.fn<() => void>(), cancelled: string[] = [];
  let store: MessengerDb, events: ReturnType<typeof createTriggerEvents>, outage: ReturnType<typeof createTriggerOutage>, runs = 0;
  const reopen = () => {
    store?.close();
    store = openMessengers(dir);
    events = createTriggerEvents({ store, ruleOf: () => ({ kind: "down", perPerson: null, perGroup: null }) });
    outage = createTriggerOutage({ store, events, triggersOf: (channel) => triggers.filter((one) => one.channel === channel), notice, changed, cancel: (channel) => { cancelled.push(...events.cancel({ place: channel })); } });
  };
  reopen();
  closes.push(() => store.close());
  /** Hands over what is due, and begins it unless told not to: which triggers, and why the channel fell. */
  const work = (begins = true) => events.due().map(({ id, trigger }) => {
    const run = `r${++runs}`;
    events.queued(id, run);
    const said = begins ? (events.begin(id)!.contents[0]!.content as { why: string }).why : "";
    if (begins) events.ended(run);
    return `${trigger} ${said}`.trim();
  });
  return { notice, changed, cancelled, work, reopen, get store() { return store; }, get events() { return events; }, get outage() { return outage; } };
}

describe("a channel that fell", () => {
  it.each(["down", "banned", "signed-out", "credentials", "in-use"] as const)("wakes the bots of its triggers that are on, told why: %s", (why) => {
    const { outage, work, changed, notice } = fixture();
    outage.out("one", why);
    expect(changed).toHaveBeenCalledOnce();
    expect(work()).toEqual([`a ${why}`, `b ${why}`]);
    expect(notice.out.mock.calls).toEqual([["one", why]]);
  });

  it("wakes them once for each outage, also when the server restarts in it or the reason changes", () => {
    const made = fixture();
    made.outage.out("one", "down");
    expect(made.work()).toHaveLength(2);
    made.outage.out("one", "down");
    made.outage.out("one", "banned");
    made.reopen();
    made.outage.out("one", "down");
    expect([made.work(), made.notice.out.mock.calls.map(([, why]) => why)], "the same reason is not said twice").toEqual([[], ["down", "banned", "down"]]);
    made.outage.over("one");
    made.outage.out("one", "down");
    expect(made.work(), "another outage").toHaveLength(2);
  });

  it("says nothing when the start of the server finds what was already told, and says what never was", () => {
    const made = fixture();
    made.outage.out("one", "signed-out");
    expect(made.work()).toHaveLength(2);
    for (const _start of [1, 2]) { made.reopen(); made.outage.out("one", "signed-out"); }
    expect([made.work(), made.notice.out.mock.calls]).toEqual([[], [["one", "signed-out"]]]);
  });

  it("says again, on the next try, a notice that could not be left", () => {
    const { outage, notice, work } = fixture();
    notice.out.mockImplementationOnce(() => { throw new Error("inbox"); });
    expect(() => outage.out("one", "down")).toThrow("inbox");
    expect(work()).toHaveLength(2);
    outage.out("one", "down");
    expect([work(), notice.out.mock.calls.length]).toEqual([[], 2]);
  });

  it("does not when the service only limits it, which ends an outage as being back does", () => {
    const { outage, work, notice } = fixture();
    outage.out("one", "limited");
    expect(work()).toEqual([]);
    outage.out("one", "down");
    work();
    outage.out("one", "limited");
    outage.out("one", "down");
    expect(work()).toHaveLength(2);
    expect(notice.out).toHaveBeenCalledTimes(4);
  });
});

describe("a channel that is back, or that nobody wants on", () => {
  it("takes out of the queue the work that did not begin, and leaves alone the one that did", () => {
    const made = fixture();
    made.outage.out("one", "down"); made.outage.out("two", "down");
    const [first] = made.events.due();
    made.events.queued(first!.id, "began"); made.events.begin(first!.id);
    made.work(false);
    made.outage.over("one");
    expect(made.cancelled, "b's, and not a's nor another channel's").toEqual(["r1"]);
    expect(made.events.running()).toEqual(["began", "r2"]);
    expect(made.notice.over.mock.calls).toEqual([["one"]]);
  });
});

describe("the notice to who has to look", () => {
  it("is the same whatever becomes of the triggers", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined), { outage, notice, store, work } = fixture();
    store.db.exec("CREATE TRIGGER broken BEFORE INSERT ON trigger_outages BEGIN SELECT RAISE(ABORT, 'PLANTED'); END; CREATE TRIGGER kept BEFORE DELETE ON trigger_outages BEGIN SELECT RAISE(ABORT, 'PLANTED'); END; INSERT INTO trigger_events (trigger, place, ref, at, received_at) VALUES ('z', 'z', '0000000000000000000000000000000000000000000', 1, 1)");
    expect(() => outage.out("one", "down")).not.toThrow();
    expect([notice.out.mock.calls, work()]).toEqual([[["one", "down"]], []]);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("PLANTED");
    expect(logged).toHaveBeenCalledOnce();
  });

  it("failing does not keep the bots asleep", () => {
    const { outage, notice, work } = fixture();
    notice.out.mockImplementation(() => { throw new Error("inbox"); });
    expect(() => outage.out("one", "down")).toThrow("inbox");
    expect(work()).toHaveLength(2);
  });

  it("writes the outage and what it wakes together, or neither", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { outage, store, work } = fixture();
    store.db.exec("CREATE TRIGGER broken BEFORE INSERT ON trigger_events WHEN NEW.trigger = 'b' BEGIN SELECT RAISE(ABORT, 'x'); END");
    outage.out("one", "down");
    store.db.exec("DROP TRIGGER broken");
    outage.out("one", "down");
    expect(work()).toHaveLength(2);
  });
});
