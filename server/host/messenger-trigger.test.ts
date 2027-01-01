// What waits for a trigger becomes work of its bot, in a line of its own; the queue and the conversations are faked.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutomationPause } from "../../shared/routines.ts";
import type { TriggerStanding } from "../../shared/messenger-triggers.ts";
import type { MessengerTrigger } from "../identity/messenger-triggers.ts";
import { openMessengers } from "../messengers/db.ts";
import { createTriggerEvents } from "../messengers/trigger-events.ts";
import { personKeyOf } from "../person-key.ts";
import type { RoutineRun } from "../routines.ts";
import { batchSaves } from "../save-batch.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createTriggerWork, isTriggerLine, type TriggerNotice } from "./messenger-trigger.ts";

const closes: (() => unknown)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ["setTimeout", "clearTimeout", "Date"] }); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(async () => { vi.useRealTimers(); vi.restoreAllMocks(); for (const close of closes.splice(0).toReversed()) await close(); });

const trigger = (id: string, more: Partial<MessengerTrigger> = {}): MessengerTrigger => ({
  id, link: "l1", channel: "ch_1", bot: "quotes", kind: "down", name: `Trigger ${id}`, groups: [], words: [], perPerson: null, perGroup: null,
  instructions: `Do ${id}.`, responsible: "p_ana", enabled: true, pausedReason: null, revision: 1, createdAt: 1, updatedAt: 1, ...more,
});

function fixture(zone?: (person: string) => string | undefined) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-trigger-work-")), store = openMessengers(dir);
  closes.push(() => removeTempDir(dir), () => store.close());
  const triggers = new Map([["a", trigger("a")], ["b", trigger("b", { name: "Trigger b" })]]), standing = new Map<string, TriggerStanding>(), blocked = new Map<string, AutomationPause>(), left = new Set<string>();
  const host = fakeChannelHost(["quotes"]), lines = testLines(), told: TriggerNotice[] = [], kept = new Set<string>(), messages = new Map<string, { role: string; kind: string; text: string }[]>();
  const events = createTriggerEvents({ store, ruleOf: (id) => triggers.get(id) ?? null }), opened: unknown[][] = [];
  const runs = host.seen.runs as unknown as (RoutineRun & { batchRef: string })[];
  const make = () => {
    const work = createTriggerWork({
      events, refOf: store.refOf, lines, triggers: { byId: (id) => triggers.get(id) ?? null, firesAt: (id, place) => triggers.has(id) && (standing.get(id)?.is ?? "on") === "on" && !left.has(place) },
      channelName: () => "Front desk", check: (id) => blocked.get(id), runs: host.deps.runs,
      store: { ...host.store, createTask: (...asked: Parameters<typeof host.store.createTask>) => { opened.push(asked); return host.store.createTask(...asked); }, activePath: (thread: string) => messages.get(thread) ?? [] } as never,
      kept: (thread) => kept.has(thread), ...(zone ? { zone } : {}), tell: (news) => { told.push(news); },
    });
    closes.push(() => work.stop());
    return work;
  };
  let work = make();
  work.start();
  const fell = (id = "a", place = "ch_1", ref = `${id}-${Math.random()}`) => { store.transaction(() => events.add(id, place, { id: ref, sender: null, at: Date.now(), content: { is: "fell", why: "down" } })); work.changed(); vi.advanceTimersByTime(0); };
  /** As the queue starts one: its conversation, then its text. */
  const start = (run: RoutineRun) => {
    const threadId = run.threadId ?? work.threadOf(run) ?? undefined;
    if (!threadId) return null;
    Object.assign(run, { threadId, status: "running" });
    const text = work.prompt(run);
    if (text) messages.set(threadId, [...messages.get(threadId) ?? [], { role: "user", kind: "text", text }]);
    return { threadId, text };
  };
  const end = (run: RoutineRun, status: RoutineRun["status"] = "completed") => { Object.assign(run, { status }); return work.runChanged(run); };
  const waiting = () => Number(store.db.prepare("SELECT count(*) AS n FROM trigger_events WHERE sealed IS NOT NULL").get()!.n);
  return { store, events, triggers, standing, left, blocked, host, lines, told, kept, runs, fell, start, end, waiting, opened, get work() { return work; }, restart() { work.stop(); work = make(); work.start(); vi.advanceTimersByTime(0); } };
}

describe("one that fired", () => {
  it("is titled with the hour of who answers for it", () => {
    const { runs, fell, start, opened } = fixture((person) => (person === personKeyOf("p_ana") ? "Asia/Tokyo" : undefined));
    fell();
    start(runs[0]!);
    expect(opened[0]![1]).toBe(`Trigger a · ${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ")}`);
  });

  it("is one run of its bot, for who answers for it, and one conversation of its own line, closed as it ends", () => {
    const { runs, fell, start, end, lines, host, work, opened, waiting } = fixture();
    fell();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ webhookId: "a", webhookName: "Trigger a", botId: "quotes", createdBy: personKeyOf("p_ana"), batchRef: runs[0]!.deliveryId });
    const { threadId, text } = start(runs[0]!)!;
    expect(text).toContain("Do a.");
    expect(waiting(), "read once").toBe(0);
    expect(opened[0]![4], "whom it is of: a subject, and no person").toMatchObject({ kind: "channel", botId: "quotes" });
    const line = lines.registry()!.lineOfThread(threadId)!;
    expect(line).toMatchObject({ bot: "quotes", origin: "group", source: "messenger-trigger:down:a", ref: expect.stringMatching(/^[\w-]{43}$/) });
    expect(work.authorOf(threadId)).toBe(personKeyOf("p_ana"));
    expect(host.store.taskByThread("quotes", threadId)!.closedBy).toBeUndefined();
    expect(end(runs[0]!)).toBe(true);
    expect(lines.registry()!.sessionOf(threadId)).toMatchObject({ outcome: "done" });
    expect(host.store.taskByThread("quotes", threadId)!.closedBy).toBeDefined();
  });

  it("is of a line for each trigger and place, and the next work of the same one is another session there", () => {
    const { runs, fell, start, end, lines } = fixture();
    const lineOf = (at: number) => lines.registry()!.lineOfThread(runs[at]!.threadId!)!.id;
    fell("a"); fell("b"); fell("a", "ch_2");
    for (const run of runs.slice()) { start(run); end(run); }
    fell("a");
    const again = start(runs[3]!)!;
    expect(new Set([0, 1, 2].map(lineOf)).size, "no two see each other's notes").toBe(3);
    expect([lineOf(3) === lineOf(0), runs[3]!.threadId === runs[0]!.threadId]).toEqual([true, false]);
    expect(again.text).toContain("Earlier sessions of this line of work");
  });

  it("stays open while someone has taken its conversation over", () => {
    const { runs, fell, start, end, lines, kept } = fixture();
    fell();
    const { threadId } = start(runs[0]!)!;
    kept.add(threadId);
    end(runs[0]!);
    expect(lines.registry()!.sessionOf(threadId)!.endedAt).toBeNull();
    fell();
    expect(runs, "which does not hold back the next work").toHaveLength(2);
  });

  it("has no conversation while the lines of work cannot be read", () => {
    const { runs, fell, lines, start } = fixture();
    fell();
    vi.spyOn(lines, "registry").mockReturnValue(null);
    expect([start(runs[0]!), runs[0]!.threadId]).toEqual([null, undefined]);
  });
});

describe("the server stopping", () => {
  it("between the queue taking it and that being written asks the queue again, by the same id", () => {
    const { runs, fell, events, restart } = fixture(), queued = vi.spyOn(events, "queued").mockImplementationOnce(() => { throw new Error("stopped"); });
    fell();
    restart();
    expect(queued).toHaveBeenCalledTimes(2);
    expect(new Set(runs.map(({ webhookId, deliveryId }) => `${webhookId} ${deliveryId}`)).size, "which answers with the run it has (routine-events.ts)").toBe(1);
  });

  it("in the middle of a turn starts it again with the same words", () => {
    const { runs, fell, start, restart } = fixture();
    fell();
    const first = start(runs[0]!)!;
    restart();
    expect(start(runs[0]!)).toEqual(first);
  });

  it("between the work being over and its conversation being closed closes it on the way up", () => {
    const { runs, fell, start, end, restart, lines } = fixture();
    fell();
    const { threadId } = start(runs[0]!)!;
    vi.spyOn(lines.registry()!, "endSession").mockImplementationOnce(() => { throw new Error("stopped"); });
    expect(() => end(runs[0]!)).toThrow("stopped");
    restart();
    expect(lines.registry()!.sessionOf(threadId)).toMatchObject({ outcome: "done" });
  });

  // The queue's file is written when its pass returns (save-batch.ts): until then a stop leaves the run as running.
  it("before the queue has written that the work is over finds nothing noted, so no other work of it is made", async () => {
    const { runs, fell, start, end, lines, waiting, events } = fixture(), ended = vi.spyOn(events, "ended");
    fell();
    const { threadId } = start(runs[0]!)!;
    await batchSaves(async () => {
      end(runs[0]!);
      expect([ended.mock.calls.length, lines.registry()!.sessionOf(threadId)?.outcome ?? null, waiting()]).toEqual([0, null, 0]);
    });
    await Promise.resolve();
    expect(ended).toHaveBeenCalledWith(runs[0]!.id);
    expect(lines.registry()!.sessionOf(threadId)).toMatchObject({ outcome: "done" });
  });

  it("while a run ended, or was lost, lets the next work go", () => {
    const { runs, fell, start, restart, lines, told } = fixture();
    fell(); start(runs[0]!); Object.assign(runs[0]!, { status: "failed" });
    restart();
    expect(lines.registry()!.sessionOf(runs[0]!.threadId!)).toMatchObject({ outcome: "failed" });
    expect(told).toEqual([expect.objectContaining({ type: "failed", trigger: "a" })]);
    fell();
    runs.splice(0);
    restart();
    fell();
    expect(runs).toHaveLength(1);
  });
});

describe("what no longer holds", () => {
  const cases: [string, (made: ReturnType<typeof fixture>) => void][] = [
    ["it is off", ({ standing }) => standing.set("a", { is: "off" })],
    ["the group it was said in no longer is one it fires in", ({ left }) => left.add("ch_1")],
    ["its bot lost the permission", ({ standing }) => standing.set("a", { is: "waiting", why: "permission" })],
    ["who answers for it may not", ({ blocked }) => blocked.set("a", "author-lacks-permission")],
    ["it is gone, with its channel", ({ triggers }) => triggers.delete("a")],
  ];
  it.each(cases)("does not run when %s, and what waited is gone", (_what, change) => {
    const before = fixture();
    change(before);
    before.fell();
    expect([before.runs.length, before.waiting()]).toEqual([0, 0]);

    const queued = fixture();
    queued.fell();
    change(queued);
    expect(queued.start(queued.runs[0]!), "read again as it starts").toBeNull();
    expect([queued.waiting(), queued.opened]).toEqual([0, []]);
    queued.end(queued.runs[0]!, "failed");
    expect(queued.told, "nobody is told of a failure that was none").toEqual([]);

    const again = fixture();
    again.fell();
    const thread = again.start(again.runs[0]!)!.threadId;
    change(again);
    expect(again.start(again.runs[0]!), "nor does it start a second time").toEqual({ threadId: thread, text: null });
  });

  it("leaves the queue as soon as it is turned off", () => {
    const { runs, fell, work, waiting } = fixture();
    fell(); fell("b");
    work.cancelQueued("a");
    expect([runs.map(({ status }) => status), waiting()]).toEqual([["cancelled", "queued"], 1]);
    fell("a", "ch_2");
    work.cancelAt("ch_1");
    expect([runs.map(({ status }) => status), waiting()]).toEqual([["cancelled", "cancelled", "queued"], 1]);
  });
});

describe("a queue that refuses", () => {
  it("is asked again a minute later, and the others do not wait for it", () => {
    const { runs, fell, host } = fixture();
    vi.spyOn(host.deps.runs, "enqueueWebhook").mockImplementationOnce(() => { throw new Error("PLANTED"); });
    fell("a"); fell("b");
    expect(runs.map(({ webhookId }) => webhookId)).toContain("b");
    vi.advanceTimersByTime(60_000);
    expect(runs.map(({ webhookId }) => webhookId).toSorted()).toEqual(["a", "b"]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("PLANTED");
  });

  it("is not asked over and over", () => {
    const { fell, host } = fixture(), asked = vi.spyOn(host.deps.runs, "enqueueWebhook").mockImplementation(() => { throw new Error("full"); });
    fell();
    for (let second = 0; second < 59; second++) vi.advanceTimersByTime(1_000);
    expect(asked).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_000);
    expect(asked).toHaveBeenCalledTimes(2);
  });
});

describe("who answers for it", () => {
  it("is told of a failure, and not of what someone stopped", () => {
    const { runs, fell, start, end, told } = fixture();
    fell(); start(runs[0]!); end(runs[0]!, "cancelled");
    expect(told).toEqual([]);
    fell(); start(runs[1]!); end(runs[1]!, "failed");
    expect(told).toEqual([{ type: "failed", trigger: "a", bot: "quotes", person: personKeyOf("p_ana"), name: "Trigger a" }]);
  });

  it("is told that some were not kept", () => {
    const made = fixture();
    made.triggers.set("a", trigger("a", { kind: "word", perPerson: 1, perGroup: 20 }));
    made.store.transaction(() => { for (const id of ["1", "2"]) made.events.add("a", "g", { id, sender: "lia", at: 1, content: { is: "text", member: 1, text: "x" } }); });
    made.work.changed();
    vi.advanceTimersByTime(60_000);
    expect(made.told).toEqual([{ type: "dropped", trigger: "a", bot: "quotes", person: personKeyOf("p_ana"), name: "Trigger a" }]);
  });
});

it("a run of something else is none of its business", () => {
  const { work, lines } = fixture(), run = { id: "r", botId: "quotes", webhookId: "a", batchRef: "b1", status: "completed", threadId: "t" } as RoutineRun;
  expect([work.threadOf(run), work.prompt(run), work.runChanged(run), work.whereTo(run), work.takes(run)]).toEqual([null, null, false, null, false]);
  lines.registry()!.startSession({ bot: "quotes", origin: "group", source: "messenger:ch_1", ref: "r".repeat(43) }, "t");
  expect([work.authorOf("t"), work.authorOf("nowhere")]).toEqual([null, null]);
});

it("says where a run would work before it has a conversation, so that a line someone holds holds it", () => {
  const { runs, fell, work, start, lines } = fixture();
  fell();
  const at = work.whereTo(runs[0]!) as { key: never };
  expect(at).toMatchObject({ key: { bot: "quotes", origin: "group", source: "messenger-trigger:down:a" } });
  const { threadId } = start(runs[0]!)!;
  expect(lines.registry()!.lineAt(at.key)!.id).toBe(lines.registry()!.lineOfThread(threadId)!.id);
});

it("a line is a trigger's by its source, and not by being of a group", () => {
  const line = (source: string, origin = "group") => ({ origin, source }) as never;
  expect([line("messenger-trigger:a"), line("messenger:ch_1"), line("ch_event"), line("demand"), line("messenger-trigger:a", "item"), null].map(isTriggerLine)).toEqual([true, false, false, false, false, false]);
});

it("tells which line a conversation of a trigger is of, and about which of its groups, by the server's own record", () => {
  const { work, events, triggers, runs, start, store, lines } = fixture();
  triggers.set("a", trigger("a", { kind: "word", groups: ["conversation-1", "conversation-2"], perPerson: 3, perGroup: 20 }));
  store.transaction(() => events.add("a", "conversation-2", { id: "m1", sender: "s1", at: Date.now(), content: { text: "leak" } }));
  work.changed();
  vi.advanceTimersByTime(61_000);
  const { threadId } = start(runs[0]!)!;
  expect(work.lineOf(threadId)).toEqual({ line: lines.registry()!.lineOfThread(threadId)!.id, trigger: "a", group: "conversation-2" });
  expect(work.lineOf("nowhere")).toBeNull();
  triggers.set("a", trigger("a", { kind: "word", groups: ["conversation-1"], perPerson: 3, perGroup: 20 }));
  expect(work.lineOf(threadId), "a group it no longer watches").toMatchObject({ group: null });
  triggers.delete("a");
  expect(work.lineOf(threadId), "a line outlives its trigger, and stays marked").toMatchObject({ group: null });
});

describe("whether the work of a conversation is confined (spec section 5)", () => {
  const ofGroup = (kind: MessengerTrigger["kind"]) => {
    const made = fixture();
    made.triggers.set("a", trigger("a", { kind, groups: ["ch_1"] }));
    made.fell();
    vi.advanceTimersByTime(180_000);
    return Object.assign(made, { threadId: made.start(made.runs[0]!)!.threadId });
  };

  it("is so for a trigger of a group, and not for a channel that falls or a conversation of no trigger", () => {
    for (const kind of ["word", "newcomer"] as const) {
      const { work, threadId } = ofGroup(kind);
      expect(work.confinedOf(threadId), kind).toBe(true);
      expect(work.confinedOf("elsewhere")).toBe(false);
    }
    const down = ofGroup("down");
    expect(down.work.confinedOf(down.threadId)).toBe(false);
  });

  it("is so whenever it cannot be read what the conversation is for", () => {
    const gone = ofGroup("down");
    gone.triggers.delete("a");
    expect(gone.work.confinedOf(gone.threadId), "a trigger that is no more").toBe(true);

    const unlined = ofGroup("down");
    vi.spyOn(unlined.lines, "registry").mockReturnValue(null);
    expect(unlined.work.confinedOf(unlined.threadId), "no lines of work").toBe(true);

    const broken = ofGroup("down");
    vi.spyOn(broken.host.store, "botByThread").mockImplementation(() => { throw new Error("unread"); });
    broken.restart();
    expect(broken.work.confinedOf(broken.threadId), "no store").toBe(true);
  });
});
