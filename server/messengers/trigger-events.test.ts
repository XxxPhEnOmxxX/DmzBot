import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { openMessengers, type MessengerDb } from "./db.ts";
import { createTriggerEvents, type TriggerRule } from "./trigger-events.ts";

const SECOND = 1_000, MINUTE = 60 * SECOND, DAY = 24 * 60 * MINUTE, START = 1_800_000_000_000;
const closes: (() => unknown)[] = [];
afterEach(async () => { for (const close of closes.splice(0).toReversed()) await close(); });

const WORD: TriggerRule = { kind: "word", perPerson: 20, perGroup: 100 };

function fixture(rules: Record<string, TriggerRule> = { w: WORD, n: { ...WORD, kind: "newcomer" }, d: { kind: "down", perPerson: null, perGroup: null } }) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-trigger-events-"));
  closes.push(() => removeTempDir(dir));
  let store: MessengerDb, events: ReturnType<typeof createTriggerEvents>, time = START, count = 0;
  /** As the server finds it after it stopped. */
  const reopen = () => { store?.close(); store = openMessengers(dir); events = createTriggerEvents({ store, ruleOf: (id) => rules[id] ?? null, now: () => time }); };
  reopen();
  closes.push(() => store.close());
  const add = (more: { trigger?: string; place?: string; id?: string; sender?: string | null; text?: string } = {}) => {
    const { trigger = "w", place = "g", id = `m${++count}`, sender = `person-${count}`, text = id } = more;
    return store.transaction(() => events.add(trigger, place, { id, sender, at: time - 5, content: { text } }));
  };
  /** The one batch that is due, handed to a run. */
  const run = (id: string) => { const [batch] = events.due(); events.queued(batch!.id, id); return batch!.id; };
  const texts = (batch: string) => events.begin(batch)?.contents.map(({ content }) => (content as { text: string }).text);
  const bytes = () => readdirSync(dir).map((name) => readFileSync(join(dir, name), "latin1")).join("");
  return { rules, add, run, texts, bytes, reopen, pass: (ms: number) => { time += ms; }, get events() { return events; }, get store() { return store; }, get time() { return time; } };
}

describe("what a trigger waits for", () => {
  it("is joined for a minute after the first, and what comes later is of the next work", () => {
    const at = fixture();
    at.add({ text: "one" }); at.pass(59 * SECOND); at.add({ text: "two" });
    expect(at.events.due()).toEqual([]);
    expect(at.events.nextDue()).toBe(START + MINUTE);
    at.pass(2 * SECOND); at.add({ text: "three" });
    const [batch, ...more] = at.events.due();
    expect([batch, more]).toEqual([{ id: expect.stringMatching(/^mt_/), trigger: "w", place: "g" }, []]);
    at.events.queued(batch!.id, "r1");
    expect(at.events.begin(batch!.id)).toEqual({ trigger: "w", place: "g", more: 0, contents: [{ at: START - 5, content: { text: "one" } }, { at: START + 59 * SECOND - 5, content: { text: "two" } }] });
    at.events.ended("r1");
    expect(at.events.due(), "its own minute").toEqual([]);
    at.pass(MINUTE);
    expect(at.texts(at.run("r2"))).toEqual(["three"]);
  });

  it("is joined for two minutes when it is someone new, and not at all when it is a channel that fell", () => {
    const at = fixture();
    at.add({ trigger: "n" }); at.pass(119 * SECOND); at.add({ trigger: "n" });
    expect(at.events.due()).toEqual([]);
    at.pass(SECOND);
    expect(at.texts(at.run("r1"))).toHaveLength(2);
    at.add({ trigger: "d", place: "ch_1", sender: null, text: "fell" });
    expect(at.events.nextDue()).toBe(at.time);
    expect(at.texts(at.run("r2"))).toEqual(["fell"]);
  });

  it("is of twenty at most, and the next work has the rest", () => {
    const at = fixture();
    for (let n = 0; n < 21; n++) at.add();
    at.pass(MINUTE);
    expect(at.texts(at.run("r1"))).toHaveLength(20);
    expect(at.events.due()).toEqual([]);
    at.events.ended("r1");
    expect(at.texts(at.run("r2"))).toEqual(["m21"]);
    at.events.ended("r2");
    expect([at.events.due(), at.events.nextDue()]).toEqual([[], null]);
  });

  it("is one work at a time in each place, and all that came meanwhile is one work after it", () => {
    const at = fixture();
    at.add(); at.pass(MINUTE);
    at.texts(at.run("r1"));
    at.add(); at.pass(3 * MINUTE); at.add(); at.add({ place: "other" }); at.pass(MINUTE);
    expect(at.events.due().map(({ place }) => place), "another place does not wait for it").toEqual(["other"]);
    at.run("r2");
    expect(at.events.nextDue(), "nothing to wake for while they run").toBeNull();
    at.events.ended("r1");
    expect(at.texts(at.run("r3"))).toEqual(["m2", "m3"]);
  });
});

describe("what comes again", () => {
  it("is known by its trigger and place, while its mark is there: for thirty days", () => {
    const at = fixture();
    expect([at.add({ id: "x" }), at.add({ id: "x" }), at.add({ id: "x", trigger: "n" }), at.add({ id: "x", place: "other" })]).toEqual(["kept", "known", "kept", "kept"]);
    at.pass(2 * MINUTE);
    for (const { id } of at.events.due()) { at.events.queued(id, id); at.events.begin(id); at.events.ended(id); }
    at.reopen();
    at.pass(29 * DAY);
    expect(at.add({ id: "x" })).toBe("known");
    at.pass(DAY);
    expect(at.add({ id: "x" })).toBe("kept");
  });
});

describe("the brake", () => {
  const rules = () => ({ w: { ...WORD, perPerson: 3, perGroup: 20 }, n: WORD });

  it("takes three of one person in ten minutes, and what is past it is counted and never written", () => {
    const at = fixture(rules()), lia = (text = "x") => at.add({ sender: "lia-5511", text });
    expect([lia(), lia(), lia(), lia("PLANTED")]).toEqual(["kept", "kept", "kept", "dropped"]);
    expect(at.add({ sender: "bo" }), "someone else has their own count").toBe("kept");
    expect(at.add({ sender: "lia-5511", place: "other" }), "and so does each place").toBe("kept");
    expect(at.store.db.prepare("SELECT count(*) AS n FROM trigger_events WHERE place = 'g'").get()!.n).toBe(4);
    at.reopen();
    expect(lia(), "stopping does not start the count over").toBe("dropped");
    at.pass(MINUTE);
    const [batch] = at.events.due();
    expect(at.events.begin(batch!.id)).toMatchObject({ more: 2, contents: { length: 4 } });
    expect(lia(), "nor does the work beginning").toBe("dropped");
    at.pass(9 * MINUTE);
    expect(lia()).toBe("kept");
    at.events.queued(batch!.id, "r1"); at.events.ended("r1");
    at.pass(MINUTE);
    expect(at.events.begin(at.events.due().find(({ place }) => place === "g")!.id), "each is told of once").toMatchObject({ more: 1, contents: { length: 1 } });
    expect(at.bytes()).not.toMatch(/PLANTED|lia-5511/);
  });

  it("takes twenty of the whole group, and what the trigger says now", () => {
    const at = fixture(rules());
    for (let n = 0; n < 20; n++) expect(at.add()).toBe("kept");
    expect(at.add()).toBe("dropped");
    at.rules.w = { ...at.rules.w!, perGroup: 21 };
    expect([at.add(), at.add()]).toEqual(["kept", "dropped"]);
  });

  it("is not there for a channel that falls, and nothing is kept for a trigger there is not", () => {
    const at = fixture();
    for (let n = 0; n < 30; n++) expect(at.add({ trigger: "d", place: "ch_1", sender: null })).toBe("kept");
    expect(at.add({ trigger: "gone" })).toBe("dropped");
    expect(at.store.db.prepare("SELECT count(*) AS n FROM trigger_overflow").get()!.n).toBe(0);
  });

  it("is also a hundred waiting, past which they are only counted", () => {
    const at = fixture();
    for (let n = 0; n < 100; n++) expect(at.add()).toBe("kept");
    at.pass(11 * MINUTE);
    expect([at.add({ text: "PLANTED" }), at.add({ place: "other" })]).toEqual(["dropped", "kept"]);
    at.texts(at.run("r1"));
    expect(at.add(), "twenty began").toBe("kept");
  });

  it("is told to who answers for it once a day, and only when there was more since", () => {
    const at = fixture({ w: { ...WORD, perPerson: 1 }, n: { ...WORD, perPerson: 1 } }), over = (trigger: string, place = "g") => { at.add({ trigger, place, sender: "lia" }); at.add({ trigger, place, sender: "lia" }); };
    expect(at.events.toTell()).toEqual([]);
    over("w"); over("w", "other");
    expect(at.events.toTell()).toEqual(["w"]);
    over("w"); over("n"); over("w", "third");
    expect(at.events.toTell()).toEqual(["n"]);
    at.reopen();
    at.pass(DAY);
    expect(at.events.toTell(), "of what came after they were told").toEqual(["w"]);
    at.pass(2 * DAY);
    expect(at.events.toTell()).toEqual([]);
  });
});

describe("what was written", () => {
  it("is sealed while it waits, and is gone once its work begins", () => {
    const at = fixture(), kept = () => at.store.db.prepare("SELECT sealed FROM trigger_events").all().map(({ sealed }) => sealed as Uint8Array | null);
    at.add({ id: "ID-PLANTED", sender: "SENDER-PLANTED", text: "TEXT-PLANTED" });
    const sealed = Buffer.from(kept()[0]!).toString("latin1");
    expect(at.bytes()).toContain(sealed);
    at.pass(MINUTE);
    expect(at.texts(at.run("r1"))).toEqual(["TEXT-PLANTED"]);
    expect(kept()).toEqual([null]);
    at.store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(at.bytes()).not.toContain(sealed);
    expect(at.bytes()).not.toMatch(/PLANTED/);
  });

  it("that no longer opens is counted as not kept", () => {
    const at = fixture();
    at.add(); at.add();
    at.store.db.exec("UPDATE trigger_events SET sealed = (SELECT sealed FROM trigger_events WHERE number = 2) WHERE number = 1");
    at.pass(MINUTE);
    expect(at.events.begin(at.run("r1"))).toMatchObject({ more: 1, contents: [{ content: { text: "m2" } }] });
  });
});

describe("the server stopping", () => {
  it("between any two writes finds the same work, by the same id, until a run has it", () => {
    const at = fixture();
    at.add(); at.reopen(); at.add(); at.pass(MINUTE);
    const first = at.events.due();
    at.reopen();
    expect(at.events.due(), "it was not handed over").toEqual(first);
    at.events.begin(first[0]!.id);
    at.reopen();
    expect(at.events.due(), "its run began, and nobody wrote which").toEqual(first);
    expect(at.events.begin(first[0]!.id), "read once").toBeNull();
    at.events.queued(first[0]!.id, "r1");
    at.reopen();
    expect(at.events.due()).toEqual([]);
    at.add(); at.pass(MINUTE);
    expect(at.events.due(), "it still runs").toEqual([]);
    at.events.ended("r1");
    at.reopen();
    expect(at.texts(at.events.due()[0]!.id)).toEqual(["m3"]);
  });

  it("while it is written leaves all of it or nothing, and it is not written outside the caller's transaction", () => {
    const at = fixture();
    expect(() => at.store.transaction(() => { at.events.add("w", "g", { id: "x", sender: "s", at: 1, content: {} }); throw new Error("stopped"); })).toThrow("stopped");
    expect(at.add({ id: "x" })).toBe("kept");
    expect(() => at.events.add("w", "g", { id: "y", sender: "s", at: 1, content: {} })).toThrow(/transaction/);
  });
});

it("says where a batch is of, and which runs it still waits for", () => {
  const at = fixture();
  at.add(); at.add({ place: "other" }); at.pass(MINUTE);
  const [one] = at.events.due(), id = at.run("r1");
  expect([at.events.batch(id), at.events.batch("mt_none"), at.events.running()]).toEqual([one, null, ["r1"]]);
  at.events.begin(id);
  expect([at.events.batch(id), at.events.running()]).toEqual([one, ["r1"]]);
  at.events.ended("r1");
  expect([at.events.batch(id), at.events.running()]).toEqual([null, []]);
});

it("the clock set back does not put what comes into a work that began", () => {
  const at = fixture();
  at.add(); at.pass(MINUTE);
  at.texts(at.run("r1"));
  at.pass(-MINUTE); at.add({ text: "later" });
  at.events.ended("r1");
  at.pass(MINUTE);
  expect(at.texts(at.run("r2"))).toEqual(["later"]);
});

it("the clock set back while a work waits for its run puts what comes into it, and all of it ends with it", () => {
  const at = fixture();
  at.add(); at.pass(MINUTE);
  const batch = at.run("r1");
  at.pass(-MINUTE); at.add();
  expect(at.texts(batch)).toEqual(["m1", "m2"]);
  at.events.ended("r1");
  at.pass(MINUTE);
  expect(at.events.due(), "or its id, which a run already had, would never run again").toEqual([]);
});

describe("what no longer holds", () => {
  it("is let go before its work begins, by its batch, its trigger or its place, and stays known", () => {
    const at = fixture(), waiting = () => at.store.db.prepare("SELECT trigger, place FROM trigger_events WHERE sealed IS NOT NULL ORDER BY number").all().map(({ trigger, place }) => `${trigger} ${place}`);
    at.add({ id: "x" }); at.add({ place: "other" }); at.add({ trigger: "n" }); at.add({ trigger: "n", place: "other" });
    at.pass(2 * MINUTE);
    const [batch] = at.events.due();
    at.events.queued(batch!.id, "r1");
    expect(at.events.cancel({ batch: batch!.id }), "the runs to take out of the queue").toEqual(["r1"]);
    expect([waiting(), at.add({ id: "x" }), at.events.begin(batch!.id)]).toEqual([["w other", "n g", "n other"], "known", null]);
    expect(at.events.cancel({ trigger: "w" })).toEqual([]);
    expect(waiting()).toEqual(["n g", "n other"]);
    at.events.cancel({ place: "other" });
    expect(waiting()).toEqual(["n g"]);
  });

  it("leaves alone the work that began, and takes what was only counted with what waited", () => {
    const at = fixture({ w: { ...WORD, perPerson: 1 } });
    at.add({ sender: "lia" }); at.pass(MINUTE);
    at.texts(at.run("r1"));
    at.add({ sender: "lia" }); at.add({ sender: "bo" });
    expect(at.events.cancel({ trigger: "w" })).toEqual([]);
    at.add({ sender: "eva" }); at.pass(MINUTE);
    expect(at.events.due(), "r1 still runs").toEqual([]);
    at.events.ended("r1");
    expect(at.events.begin(at.run("r2"))).toMatchObject({ more: 0, contents: { length: 1 } });
  });

  it("goes whole, marks and counts too, with its place or its trigger, and of a trigger that is no more by itself", () => {
    const at = fixture({ w: { ...WORD, perPerson: 1 }, n: { ...WORD, perPerson: 1 } }), left = () => ["trigger_events", "trigger_overflow"].map((table) => at.store.db.prepare(`SELECT trigger, place FROM ${table} ORDER BY trigger, place`).all().map(({ trigger, place }) => `${trigger} ${place}`));
    for (const trigger of ["w", "n"]) for (const place of ["g", "other"]) for (let n = 0; n < 2; n++) at.add({ trigger, place, sender: "lia" });
    expect(left()).toEqual([["n g", "n other", "w g", "w other"], ["n g", "n other", "w g", "w other"]]);
    at.events.forget({ place: "g" });
    expect(left()).toEqual([["n other", "w other"], ["n other", "w other"]]);
    at.events.forget({ trigger: "n" });
    expect(left()).toEqual([["w other"], ["w other"]]);
    delete at.rules.w;
    expect([at.events.nextDue(), at.events.due(), left()]).toEqual([at.time, [], [[], []]]);
  });
});
