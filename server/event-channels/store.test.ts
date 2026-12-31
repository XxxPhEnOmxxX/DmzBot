import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { decide } from "./engine.ts";
import { CHANNELS_KEY_FILE } from "./seal.ts";
import { CHANNELS_DB_FILE, type EventChannels, type NewRevision, openEventChannels, SAMPLE_KEEP_MS } from "./store.ts";
import { subjectLimit } from "./subject-limit.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
type Edit = (node: (id: string) => FlowNode & Record<string, any>, flow: FlowDocument) => void;

const open: EventChannels[] = [], dirs: string[] = [];
afterEach(() => {
  for (const one of open.splice(0)) try { one.close(); } catch {}
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function world(name = "work-orders", edit?: Edit, more: Omit<Parameters<typeof openEventChannels>[1] & object, "now"> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-store-")), clock = { now: Date.UTC(2026, 11, 22, 12) };
  dirs.push(dir);
  const flow = load(name);
  edit?.((id) => flow.nodes.find((node) => node.id === id)!, flow);
  const start = () => { const one = openEventChannels(dir, { now: () => clock.now, ...more }); open.push(one); return one; };
  const box = { store: start(), id: "" };
  const revision = (more: Partial<NewRevision> = {}): NewRevision => ({ flow, slots: { "north-team": { bots: ["a"] } }, log: true, by: "p_author", ...more });
  box.id = box.store.create(revision()).id;
  const secret = box.store.newSecret(box.id, "secret");
  box.store.setState(box.id, "on");
  const send = (body: unknown) => {
    const channel = box.store.get(box.id)!;
    return box.store.apply(box.id, (known) => decide(channel.flow, { body, header: () => undefined }, known));
  };
  const restart = () => { try { box.store.close(); } catch {} box.store = start(); };
  const bytes = () => readdirSync(dir).filter((file) => file.startsWith(CHANNELS_DB_FILE)).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("");
  /** Lets the wait pass and starts what may go, each in a run named as its batch. */
  const run = (ms = 5_000) => { clock.now += ms; return box.store.due().ready.map((batch) => { box.store.queued(batch.id, batch.id); return { ...batch, ...box.store.start(batch.id)! }; }); };
  return { dir, clock, box, secret, revision, send, restart, bytes, run };
}

let tick = 0;
const order = (more: object = {}, id = `e${++tick}`) => ({ event: "OrderChanged", eventId: id, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z", ...more } });
const note = (text: string, id = `e${++tick}`) => ({ event: "NoteAdded", eventId: id, sentAt: "2026-12-22T12:00:00Z", note: { text, createdAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north" } } });

describe("the events a run is about", () => {
  it("are read back while it works, its own alone, those from outside marked so", () => {
    const { box, send, run } = world();
    send(order({ status: "new" }));
    const [first] = run();
    send(order({ id: 8, status: "new" }));
    const [second] = run();
    expect(box.store.events(first!.id)).toEqual(first!.events);
    expect(box.store.events(first!.id)).toMatchObject([{ type: "OrderChanged", outside: true }]);
    expect(box.store.events(first!.id)).not.toEqual(box.store.events(second!.id));
    box.store.finished(first!.id);
    expect(box.store.events(first!.id)).toBeNull();
    expect(box.store.events("no-such-run")).toBeNull();
  });
});

describe("a channel and its revisions", () => {
  it("is the same after a restart, with its secret, and starts as a draft nobody can call", () => {
    const one = world();
    one.restart();
    expect(one.box.store.get(one.box.id)).toMatchObject({ state: "on", connected: true, revision: 1, author: "p_author", slots: { "north-team": { bots: ["a"] } } });
    expect(one.box.store.secret(one.box.id, "secret")).toBe(one.secret);
    const draft = one.box.store.create(one.revision());
    expect(draft).toMatchObject({ state: "draft", connected: false });
    expect(draft.id).toMatch(/^ch_[\w-]{16,}$/);
    expect(one.box.store.secret(draft.id, "secret")).toBeNull();
    expect(() => one.box.store.setState(draft.id, "on")).toThrow();
  });

  it("refuses an old revision and a flow that is not valid, and changes nothing", () => {
    const { box, revision } = world();
    expect(box.store.revise(box.id, 1, revision({ log: false, card: "card1" }))).toMatchObject({ revision: 2, log: false });
    expect(() => box.store.revise(box.id, 1, revision())).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => box.store.revise(box.id, 2, revision({ flow: { ...load("work-orders"), links: [] } }))).toThrow(expect.objectContaining({ status: 400 }));
    expect(box.store.get(box.id)).toMatchObject({ revision: 2, log: false });
    expect(box.store.revisions(box.id)).toMatchObject([{ number: 2, card: "card1" }, { number: 1, card: null }]);
  });

  it("keeps the last fifty revisions", () => {
    const { box, revision } = world();
    for (let at = 1; at < 55; at++) box.store.revise(box.id, at, revision());
    expect(box.store.revisions(box.id).map(({ number }) => number)).toEqual(Array.from({ length: 50 }, (_one, at) => 55 - at));
  });

  it("gives the same flow object until it is revised, and nobody can edit it", () => {
    const { box, revision } = world(), { flow } = box.store.get(box.id)!;
    expect(box.store.get(box.id)!.flow).toBe(flow);
    expect(() => { flow.nodes[0]!.mode = "poll"; }).toThrow();
    box.store.revise(box.id, 1, revision());
    expect(box.store.get(box.id)!.flow).not.toBe(flow);
  });

  it("has one secret at a time", () => {
    const { box, secret } = world(), next = box.store.newSecret(box.id, "secret");
    expect(next).not.toBe(secret);
    expect(next.length).toBeGreaterThanOrEqual(32);
    expect(box.store.secret(box.id, "secret")).toBe(next);
    expect(box.store.secret(box.id, "token")).toBeNull();
  });
});

describe("one event", () => {
  it("goes in whole or not at all", () => {
    const { box, send, dir } = world();
    const spy = new DatabaseSync(join(dir, CHANNELS_DB_FILE));
    spy.exec("CREATE TRIGGER refuse BEFORE INSERT ON trail BEGIN SELECT RAISE(ABORT, 'full'); END");
    expect(() => send(order({}, "x1"))).toThrow("full");
    spy.exec("DROP TRIGGER refuse");
    spy.close();
    expect(box.store.nextDue()).toBeNull();
    expect(send(order({}, "x1")).results).toEqual([{ effect: "wake", why: null }]);
  });

  it("wakes nobody the second time it comes, for seven days, but still silences", () => {
    const { send, clock, box, run } = world();
    send(order({}, "x1"));
    for (const { id } of run()) box.store.finished(id);
    expect(send(order({}, "x1")).results).toEqual([{ effect: "ignored", why: "repeated" }]);
    send(order({ assigneeId: "9" }, "x2"));
    expect(send(order({ assigneeId: "9" }, "x2")).results).toEqual([{ effect: "state", why: "repeated" }]);
    clock.now += 7 * DAY + 1;
    box.store.sweep();
    expect(send(order({}, "x1")).results).toEqual([{ effect: "wake", why: null }]);
  });

  it("is not the repeat of one of another type with the same id", () => {
    const { send } = world();
    send(order({}, "same"));
    expect(send(note("oi", "same")).results).toEqual([{ effect: "wake", why: null }]);
  });

  it("is remembered by its subject across a restart", () => {
    const one = world("work-orders", (node) => { for (const rule of node("rules").cases) if (rule.port === "opened" || rule.port === "news") rule.when = [{ field: "status", is: "changed" }]; });
    expect(one.send(order()).results).toEqual([{ effect: "ignored", why: "no-case" }]);
    one.restart();
    expect(one.send(order({ status: "doing" })).results).toEqual([{ effect: "wake", why: null }]);
  });

  it("changes the subject while the channel is paused, and wakes nobody", () => {
    const { box, send } = world();
    box.store.setState(box.id, "paused", "by a person");
    expect(send(order()).results).toEqual([{ effect: "ignored", why: "paused" }]);
    expect(send(order({ assigneeId: "9" })).results).toEqual([{ effect: "state", why: null }]);
    box.store.setState(box.id, "on");
    expect(send(note("oi")).results).toEqual([{ effect: "ignored", why: "silenced" }]);
    expect(box.store.nextDue()).toBeNull();
  });

  it("is not the repeat of another item of the same body with the same id", () => {
    const { send } = world("alarms", (node) => { node("in").event.id = ["@body.groupKey"]; });
    const item = (instance: string) => ({ labels: { alertname: "Disk", instance, severity: "critical" }, status: "firing", startsAt: "2026-12-22T10:00:00Z" });
    const body = { groupKey: "g1", alerts: [item("a"), item("b")] };
    expect(send(body).results.map(({ effect }) => effect)).toEqual(["wake", "wake"]);
    expect(send(body).results.map(({ why }) => why)).toEqual(["repeated", "repeated"]);
  });

  it("logs the items past the hundredth, with how many and why", () => {
    const { box, send } = world("alarms");
    send({ alerts: Array.from({ length: 103 }, (_one, at) => ({ labels: { alertname: "Disk", instance: `db${at}` }, status: "resolved", fingerprint: `f${at}`, startsAt: "2026-12-22T10:00:00Z" })) });
    expect(box.store.trail(box.id)).toContainEqual(expect.objectContaining({ effect: "ignored", why: "too-many-items", count: 3 }));
  });
});

describe("a batch", () => {
  it("gathers what comes during the wait and goes once, also after a restart", () => {
    const one = world();
    one.send(order());
    one.clock.now += 3_000;
    one.send(note("primeira"));
    one.clock.now += 3_000;
    expect(one.box.store.due().ready).toEqual([]);
    one.restart();
    one.clock.now += 1_000;
    const [batch, ...rest] = one.run(0);
    expect(rest).toEqual([]);
    expect(batch).toMatchObject({ node: "call", slot: "north-team", omitted: 0 });
    expect(batch!.events.map(({ type }) => type)).toEqual(["OrderChanged", "NoteAdded"]);
    expect(batch!.events[1]!.fields).toContainEqual({ name: "note", value: "primeira" });
    expect(one.run()).toEqual([]);
  });

  it("does not wait for ever for a subject that never stops", () => {
    const { send, clock, box } = world();
    let waited = 0;
    for (; waited < 60_000 && !box.store.due().ready.length; waited += 3_000) { send(note("mais")); clock.now += 3_000; }
    expect(waited).toBeLessThanOrEqual(33_000);
  });

  it("takes events until its turn starts, and the later ones make the next", () => {
    const { send, clock, box, run } = world();
    send(order());
    clock.now += 5_000;
    const [first] = box.store.due().ready;
    box.store.queued(first!.id, "run1");
    send(note("na fila"));
    expect(box.store.start("run1")!.events).toHaveLength(2);
    send(note("no turno"));
    box.store.finished("run1");
    expect(run().map(({ events }) => events.length)).toEqual([1]);
  });

  it("is dropped when its subject is silenced or closed, with the run already queued", () => {
    const { send, clock, box } = world();
    send(order());
    clock.now += 5_000;
    box.store.queued(box.store.due().ready[0]!.id, "run1");
    expect(send(order({ status: "closed" }))).toMatchObject({ cancelled: ["run1"] });
    expect(box.store.nextDue()).toBeNull();
    send(order());
    expect(send(order({ assigneeId: "9" })).cancelled).toEqual([]);
    clock.now += 5_000;
    expect(box.store.due()).toMatchObject({ ready: [], held: [] });
  });

  it("keeps the newest twenty events and says how many it left out", () => {
    const { send, run } = world();
    for (let at = 0; at < 23; at++) send(note(`n${at}`));
    const [batch] = run();
    expect(batch!.omitted).toBe(3);
    expect(batch!.events).toHaveLength(20);
    expect(batch!.events.at(-1)!.fields).toContainEqual({ name: "note", value: "n22" });
  });

  it("keeps at most 12,000 bytes, and always the last event", () => {
    const { send, run } = world();
    for (let at = 0; at < 4; at++) send(note("ã".repeat(2_500)));
    const [batch] = run();
    expect([batch!.events.length, batch!.omitted]).toEqual([2, 2]);
    send(note("antes"));
    send(note("😀".repeat(30_000)));
    const [long] = run(), field = long!.events[0]!.fields.find(({ name }) => name === "note") as { value: string };
    expect([long!.events.length, long!.omitted]).toEqual([1, 1]);
    expect(Buffer.byteLength(JSON.stringify(long!.events[0]))).toBeLessThanOrEqual(12_000);
    expect(field.value).toMatch(/^(😀){1000,}… \(cut: \d+ characters left out\)$/u);
  });

  it("goes to the newest destination", () => {
    const { send, run } = world();
    send(order());
    send(order({ region: "south" }));
    expect(run()).toMatchObject([{ slot: "south-team" }]);
  });

  it("leaves a queued run behind when its destination changes", () => {
    const { send, clock, box, run } = world();
    send(order());
    clock.now += 5_000;
    box.store.queued(box.store.due().ready[0]!.id, "run1");
    expect(send(order({ region: "south" })).cancelled).toEqual(["run1"]);
    expect(run()).toMatchObject([{ slot: "south-team", events: [{}, {}] }]);
  });

  it("is not taken by the end of the run it left, and is another delivery for the next", () => {
    const { send, clock, box, dir } = world();
    send(order());
    clock.now += 5_000;
    const [first] = box.store.due().ready;
    box.store.queued(first!.id, "run1");
    send(order({ region: "south" }));
    box.store.finished("run1");
    expect(box.store.start("run1")).toBeNull();
    clock.now += 5_000;
    const [second] = box.store.due().ready;
    expect([second!.id, second!.round === first!.round]).toEqual([first!.id, false]);
    box.store.queued(second!.id, "run2");
    box.store.finished("run1");
    expect(box.store.start("run2")!.events).toHaveLength(2);
    box.store.finished("run2");
    box.store.finished("run1");
    const raw = new DatabaseSync(join(dir, CHANNELS_DB_FILE), { readOnly: true });
    expect(raw.prepare("SELECT (SELECT count(*) FROM batches) + (SELECT count(*) FROM batch_events) AS n").get()).toEqual({ n: 0 });
    raw.close();
  });

  it("says the same again to a second start of its run, and nothing once the run ended", () => {
    const { send, box, run, clock } = world(), since = clock.now;
    box.store.setState(box.id, "paused");
    send(order());
    box.store.setState(box.id, "on");
    send(note("de novo"));
    const [batch] = run(), again = box.store.start(batch!.id);
    expect(again).toMatchObject({ missed: { count: 1, since }, events: [{ type: "NoteAdded" }] });
    box.store.finished(batch!.id);
    expect(box.store.start(batch!.id)).toBeNull();
  });

  it("leaves none behind at a start: one whose run ended goes, one whose run was lost goes again", () => {
    const one = world();
    for (const id of [1, 2, 3, 4]) one.send(order({ id }));
    one.clock.now += 5_000;
    const ids = one.box.store.due().ready.map(({ id }) => id);
    ids.forEach((id, at) => one.box.store.queued(id, `run${at + 1}`));
    one.box.store.start("run4");
    one.restart();
    one.box.store.recover((run) => (run === "run1" ? "live" : run === "run2" ? "ended" : "gone"));
    expect(one.box.store.due().ready).toMatchObject([{ id: ids[2], round: 1 }]);
    expect(one.box.store.start("run1")!.events).toHaveLength(1);
    expect([one.box.store.start("run2"), one.box.store.start("run4")]).toEqual([null, null]);
    one.box.store.finished("run1");
    one.box.store.recover(() => "gone");
    expect(one.box.store.due().ready).toMatchObject([{ id: ids[2] }]);
  });

  it("ends with its run once, and a start finds the runs that failed before their end was written", () => {
    const one = world();
    for (const id of [1, 2, 3, 4]) one.send(order({ id }));
    one.clock.now += 5_000;
    one.box.store.due().ready.forEach(({ id }, at) => { one.box.store.queued(id, `run${at + 1}`); });
    for (const run of ["run1", "run2", "run3", "run4"]) one.box.store.start(run);
    const end = (run: string) => ({ run, channel: one.box.id, slot: "north-team", emitted: null });
    const asked = { thread: "t", channel: one.box.id, subject: "s", slot: "north-team", bot: "a", dueAt: 1 };
    for (const [id, run] of [["q1", "run1"], ["q3", "run3"], ["q4", "run4"]] as const) one.box.store.questions.open({ ...asked, id, run });
    expect([one.box.store.finished("run1", "failed"), one.box.store.finished("run1", "failed")]).toEqual([end("run1"), null]);
    one.restart();
    expect(one.box.store.recover((run) => (run === "run2" ? "failed" : run === "run4" ? "interrupted" : "ended"))).toEqual([end("run2")]);
    expect(one.box.store.questions.withdrawn().map(({ id }) => id)).toEqual(["q1", "q4"]);
    one.box.store.conversations.forget("t");
    expect(one.box.store.questions.of("t")).toEqual([]);
    expect([one.box.store.start("run2"), one.box.store.start("run3")]).toEqual([null, null]);
  });

  it("goes as many times a day for one subject as the flow says, by the strictest of the subjects that lead to the bot", () => {
    const { send, box, run, clock } = world("work-orders", (node) => { node("order").perDay = 2; });
    for (let at = 0; at < 2; at++) { send(note(`n${at}`)); expect(run()).toHaveLength(1); }
    send(note("mais uma"));
    clock.now += 5_000;
    expect(box.store.due()).toMatchObject({ ready: [], held: [{ why: "per-subject" }] });
    send(order({ id: 8 }));
    expect(run()).toHaveLength(1);
    const flow = structuredClone(box.store.get(box.id)!.flow), old = flow.nodes.find(({ id }) => id === "order")!;
    old.perDay = 30;
    expect(subjectLimit(flow, "call").perDay).toBe(30);
    flow.nodes.push({ ...old, id: "other", perDay: 3 });
    flow.links.push(["other", "gather"]);
    expect(subjectLimit(flow, "call").perDay).toBe(3);
    delete old.perDay;
    flow.links.pop();
    expect(subjectLimit(flow, "call").perDay).toBe(50);
  });

  it("goes at most fifty times a day for one subject, and the others go on", () => {
    const { send, box, run, clock } = world("work-orders", (node) => { node("call").perMinute = 120; });
    for (let at = 0; at < 50; at++) { send(note(`n${at}`)); expect(run()).toHaveLength(1); }
    send(note("mais uma"));
    clock.now += 5_000;
    expect(box.store.due()).toMatchObject({ ready: [], held: [{ why: "per-subject" }] });
    send(order({ id: 8 }));
    expect(run()).toHaveLength(1);
    clock.now += DAY;
    expect(run()).toMatchObject([{ events: [{}] }]);
  });

  it("goes again after a restart when it was let go and nobody queued it", () => {
    const one = world();
    one.send(order());
    one.clock.now += 5_000;
    expect(one.box.store.due().ready).toHaveLength(1);
    one.restart();
    expect(one.run(0)).toHaveLength(1);
    one.restart();
    expect(one.run(0)).toEqual([]);
  });

  it("is one for each event without a subject", () => {
    const { send, run } = world("contact-form");
    for (const id of ["1", "2"]) send({ form_id: id, sent_at: "2026-12-22", topic: "sales", phone: "", message: "Oi" });
    expect(run(0)).toMatchObject([{ subject: null }, { subject: null }]);
  });
});

/** A note that opens the subject again: only `open` ends a silence. */
const givesBack: Edit = (node, flow) => {
  node("rules").cases.unshift({ port: "back", when: [{ field: "note", is: "equals", value: "voltar" }] });
  flow.nodes.push({ id: "again", type: "state", set: "open" });
  flow.links.push(["rules.back", "again"]);
};

describe("what a pause kept from a subject", () => {
  it("is counted with the time of the first, without a value, and told to its next turn once", () => {
    const { box, send, clock, run, bytes } = world(), since = clock.now;
    box.store.setState(box.id, "paused");
    send(note("palavra-perdida"));
    clock.now += HOUR;
    send(order());
    send(order({ id: 8 }));
    expect(box.store.missed(box.id)).toEqual([{ subject: expect.any(String), count: 2, since }, { subject: expect.any(String), count: 1, since: since + HOUR }]);
    expect(bytes()).not.toContain("palavra-perdida");
    box.store.setState(box.id, "on");
    expect(run()).toEqual([]);
    send(order());
    expect(run()).toMatchObject([{ missed: { count: 2, since } }]);
    expect(box.store.missed(box.id)).toHaveLength(1);
    send(order());
    expect(run()).toMatchObject([{ missed: null }]);
  });

  it("is forgotten when an event closes the subject, not when silence or time does", () => {
    const { box, send, clock } = world();
    box.store.setState(box.id, "paused");
    for (const id of [1, 2, 3]) send(order({ id }));
    send(order({ id: 1, status: "closed" }));
    send(order({ id: 2, assigneeId: "9" }));
    clock.now += 8 * DAY;
    expect(box.store.sweep().closed).toHaveLength(2);
    expect(box.store.missed(box.id)).toHaveLength(2);
  });

  it("counts what a silence kept for the next turn alone: the author is told of pauses only", () => {
    const { box, send, clock, run } = world("work-orders", givesBack), since = clock.now;
    send(note("esperando"));
    send(order({ assigneeId: "9" }));
    clock.now += HOUR;
    send(note("oi"));
    expect(box.store.missed(box.id)).toEqual([]);
    send(note("voltar"));
    send(order());
    expect(run()).toMatchObject([{ missed: { count: 2, since } }]);
    box.store.setState(box.id, "paused");
    send(order({ id: 8 }));
    expect(box.store.missed(box.id)).toMatchObject([{ count: 1 }]);
  });

  it("takes in the batch that was waiting, with its queued run", () => {
    const { box, send, clock } = world();
    send(order());
    send(note("oi"));
    clock.now += 5_000;
    box.store.queued(box.store.due().ready[0]!.id, "run1");
    expect(box.store.setState(box.id, "paused").cancelled).toEqual(["run1"]);
    expect(box.store.missed(box.id)).toMatchObject([{ count: 2 }]);
    expect(box.store.nextDue()).toBeNull();
  });

  it("is counted for a flow without subjects too", () => {
    const { box, send } = world("contact-form");
    box.store.setState(box.id, "paused");
    for (const id of ["1", "2"]) send({ form_id: id, sent_at: "2026-12-22", topic: "sales", phone: "", message: "Oi" });
    expect(box.store.missed(box.id)).toMatchObject([{ subject: null, count: 2 }]);
  });
});

describe("a channel turned on again", () => {
  const talked = (one: ReturnType<typeof world>, id: number, bot = "a") => {
    one.send(order({ id }));
    const [batch] = one.run();
    one.box.store.conversations.opened({ thread: `t${id}`, bot, channel: one.box.id, subject: batch!.subject });
    one.box.store.finished(batch!.id);
    return batch!.subject;
  };
  const botOf = (slot: string) => (slot === "north-team" ? "a" : null);

  it("wakes once each subject with an open conversation with the same bot, and counts the others", () => {
    const one = world(), { box, send, run } = one, known = talked(one, 1);
    talked(one, 2, "b");
    talked(one, 3);
    box.store.setState(box.id, "paused");
    for (const id of [1, 1, 2, 4]) send(order({ id }));
    send(order({ id: 3 }));
    send(order({ id: 3, assigneeId: "9" }));
    box.store.setState(box.id, "on");
    expect(box.store.wakeMissed(box.id, botOf)).toEqual({ woken: 1, left: 3 });
    expect(box.store.wakeMissed(box.id, botOf)).toEqual({ woken: 0, left: 3 });
    expect(run(0)).toMatchObject([{ subject: known, slot: "north-team", events: [], missed: { count: 2 } }]);
    expect(box.store.wakeMissed(box.id, botOf)).toEqual({ woken: 0, left: 3 });
  });

  it("wakes whom a subject was given to right before the pause, though it has no conversation with them yet", () => {
    const one = world(), { box, send, dir } = one;
    talked(one, 1);
    send(order({ id: 1, region: "south" }));
    const raw = new DatabaseSync(join(dir, CHANNELS_DB_FILE));
    raw.exec("UPDATE subjects SET owner_node = 'call', owner_slot = 'south-team'");
    raw.close();
    box.store.setState(box.id, "paused");
    box.store.setState(box.id, "on");
    expect(box.store.wakeMissed(box.id, (slot) => (slot === "south-team" ? "b" : "a"))).toEqual({ woken: 1, left: 0 });
    expect(one.run()).toMatchObject([{ slot: "south-team" }]);
  });

  it("withdraws the questions of a subject that closed for being idle, and forgets them with the log", () => {
    const one = world(undefined, (node) => { node("order").idleHours = 1; }), { box, send, clock, dir } = one;
    send(order({ id: 1 }));
    const [batch] = one.run();
    box.store.finished(batch!.id);
    const raw = new DatabaseSync(join(dir, CHANNELS_DB_FILE), { readOnly: true }), { ref } = raw.prepare("SELECT ref FROM subjects").get() as { ref: string };
    raw.close();
    box.store.questions.open({ thread: "t", id: "q", channel: box.id, subject: ref, slot: "north-team", bot: "a", run: null, dueAt: clock.now + 2 * 3_600_000 });
    clock.now += 90 * 60_000;
    expect(box.store.sweep().closed).toEqual([]);
    box.store.setState(box.id, "paused");
    expect([box.store.sweep().closed.length, box.store.questions.withdrawn().map(({ id }) => id)]).toEqual([1, ["q"]]);
    box.store.delete(box.id, "history");
    expect(box.store.questions.of("t")).toEqual([]);
  });

  it("wakes nobody through a destination the flow no longer has", () => {
    const one = world(), { box, send, revision } = one;
    talked(one, 1);
    box.store.setState(box.id, "paused");
    send(order({ id: 1 }));
    const flow = structuredClone(revision().flow), call = flow.nodes.find((node) => node.id === "call")! as FlowNode & Record<string, any>;
    call.to = [{ value: "north", slot: "other-team" }];
    box.store.revise(box.id, 1, revision({ flow }));
    box.store.setState(box.id, "on");
    expect(box.store.wakeMissed(box.id, () => "a")).toEqual({ woken: 0, left: 1 });
  });
});

describe("a backlog", () => {
  it("is looked at a part at a time, the oldest first, and asks to be called again", () => {
    const { box, send, clock } = world("work-orders", (node) => { node("call").perMinute = 120; });
    for (let id = 1; id <= 201; id++) send(order({ id }));
    clock.now += 5_000;
    const first = box.store.due();
    expect([first.ready.length, first.held.length]).toEqual([120, 80]);
    expect(box.store.nextDue()).toBeLessThanOrEqual(clock.now);
    expect(box.store.due().held).toHaveLength(1);
    expect(box.store.nextDue()).toBe(clock.now + 60_000);
  });
});

describe("a channel that only watches", () => {
  it("decides, remembers and logs, and wakes nobody", () => {
    const { box, send, run } = world();
    box.store.setState(box.id, "watching");
    expect(send(order()).results).toEqual([{ effect: "would-wake", why: null }]);
    expect(box.store.trail(box.id)).toMatchObject([{ effect: "would-wake", slot: "north-team" }]);
    expect([box.store.nextDue(), run(), box.store.missed(box.id)]).toEqual([null, [], []]);
    expect(send(order({ assigneeId: "9" })).results).toEqual([{ effect: "state", why: null }]);
    box.store.setState(box.id, "on");
    expect(send(note("oi")).results).toEqual([{ effect: "ignored", why: "silenced" }]);
  });

  it("keeps no batch of when it was on, and marks what that leaves unsaid", () => {
    const { box, send } = world();
    send(order());
    box.store.setState(box.id, "watching");
    expect(box.store.nextDue()).toBeNull();
    expect(box.store.missed(box.id)).toMatchObject([{ count: 1 }]);
  });

  it("is paused too when the key is gone", () => {
    const one = world();
    one.box.store.setState(one.box.id, "watching");
    one.box.store.close();
    rmSync(join(one.dir, CHANNELS_KEY_FILE));
    one.box.store = openEventChannels(one.dir);
    open.push(one.box.store);
    expect(one.box.store.get(one.box.id)).toMatchObject({ state: "paused", pausedReason: "key-lost" });
  });

  it("needs a secret, as one that is on", () => {
    const { box, revision } = world(), draft = box.store.create(revision()).id;
    expect(() => box.store.setState(draft, "watching")).toThrow(expect.objectContaining({ status: 409 }));
  });
});

describe("the samples of a channel not turned on yet", () => {
  const draftOf = () => {
    const one = world(), { id } = one.box.store.create(one.revision());
    one.box.store.newSecret(id, "secret");
    one.box.id = id;
    return { ...one, collect: (body: unknown) => one.box.store.collect(id, { body, header: () => undefined }), samples: () => one.box.store.samples(id) };
  };

  it("are its first fifty events as names and types, by the types of the flow, across a restart", () => {
    const one = draftOf();
    for (let at = 0; at < 60; at++) one.collect(at % 2 ? note("palavra-sintetica-91") : order());
    one.restart();
    expect(one.samples().map(({ type, sample }) => [type, sample.events])).toEqual([["NoteAdded", 25], ["OrderChanged", 25]]);
    expect(one.samples()[0]!.sample.fields).toContainEqual({ path: "note.text", types: ["text"], present: 25, of: 25 });
    expect(one.bytes()).not.toContain("palavra-sintetica-91");
    expect([one.box.store.trail(one.box.id), one.box.store.nextDue()]).toEqual([[], null]);
  });

  it("keep an unknown type without its name anywhere, and start again when forgotten", () => {
    const one = draftOf();
    one.collect({ ...order(), event: "tipo-secreto" });
    expect(one.samples()).toMatchObject([{ type: null, sample: { events: 1 } }]);
    expect(JSON.stringify(one.samples())).not.toContain("tipo-secreto");
    expect(one.bytes()).not.toContain("tipo-secreto");
    one.box.store.forgetSamples(one.box.id);
    expect(one.samples()).toEqual([]);
  });

  it.each(["on", "watching"] as const)("go when it is turned to %s, which collects no more", (state) => {
    const one = draftOf();
    one.collect(order());
    one.box.store.setState(one.box.id, state);
    expect(one.samples()).toEqual([]);
    expect(() => one.collect(order())).toThrow(expect.objectContaining({ status: 409 }));
  });

  it("last a day", () => {
    const one = draftOf(), rows = () => { const raw = new DatabaseSync(join(one.dir, CHANNELS_DB_FILE), { readOnly: true }); try { return raw.prepare("SELECT count(*) AS n FROM samples").get(); } finally { raw.close(); } };
    one.collect(order());
    one.clock.now += SAMPLE_KEEP_MS - 1;
    one.collect(order());
    expect(one.samples()).toMatchObject([{ sample: { events: 2 } }]);
    one.clock.now += 1;
    expect(one.samples()).toEqual([]);
    one.box.store.sweep();
    expect(rows()).toEqual({ n: 0 });
  });
});

describe("the limits", () => {
  const many = (one: ReturnType<typeof world>, count: number, from = 0) => { for (let at = from; at < from + count; at++) one.send(order({ id: 100 + at })); };

  it("hold a batch over the notices a minute until there is room, and say so once", () => {
    const one = world("work-orders", (node) => { node("call").perMinute = 2; });
    many(one, 3);
    one.clock.now += 5_000;
    const first = one.box.store.due();
    expect([first.ready.length, first.held.length]).toEqual([2, 1]);
    expect(one.box.store.due()).toMatchObject({ ready: [], held: [] });
    expect(one.box.store.nextDue()).toBe(one.clock.now + 60_000);
    one.clock.now += 60_000;
    expect(one.box.store.due().ready).toHaveLength(1);
  });

  it("count each destination apart, and the day over all of them", () => {
    const one = world("work-orders", (node, flow) => { node("call").perMinute = 1; flow.perDay = 2; });
    one.send(order({ id: 1 }));
    one.send(order({ id: 2, region: "south" }));
    one.send(order({ id: 3, region: "south" }));
    expect(one.run()).toHaveLength(2);
    expect(one.run(HOUR)).toEqual([]);
    expect(one.run(DAY)).toHaveLength(1);
  });

  it("never stop a subject from being silenced, which drops what was held", () => {
    const one = world("work-orders", (node) => { node("call").perMinute = 1; });
    one.send(order({ id: 1 }));
    one.send(order({ id: 2 }));
    one.run();
    expect(one.send(order({ id: 2, assigneeId: "9" })).results).toEqual([{ effect: "state", why: null }]);
    expect(one.run(HOUR)).toEqual([]);
  });

  it("still count with the log turned off", () => {
    const one = world("work-orders", (node) => { node("call").perMinute = 1; });
    one.box.store.revise(one.box.id, 1, { ...one.revision(), log: false });
    many(one, 2);
    expect(one.run()).toHaveLength(1);
    expect(one.box.store.trail(one.box.id)).toEqual([]);
  });
});

describe("what the file holds", () => {
  const WORD = "palavra-sintetica-91";

  it("has no value waiting, no subject key, no event id and no secret", () => {
    const one = world("work-orders", (node) => { node("order").keep = ["status", "order"]; });
    one.send({ ...note(WORD, "id-de-evento-17"), note: { text: WORD, createdAt: "2026-12-22T12:00:00Z", order: { id: "chave-do-assunto-5", status: "new", assigneeId: null, region: "north" } } });
    const held = one.bytes();
    for (const text of [WORD, "chave-do-assunto-5", "id-de-evento-17", one.secret]) expect(held.includes(text), text).toBe(false);
    expect(held).toContain("north-team");
    expect(JSON.stringify(one.box.store.trail(one.box.id))).not.toContain("chave");
  });

  it("has nothing left of a batch that is done, not even sealed", () => {
    const one = world();
    one.send(note(WORD));
    const raw = new DatabaseSync(join(one.dir, CHANNELS_DB_FILE), { readOnly: true });
    const sealed = Buffer.from((raw.prepare("SELECT sealed FROM batch_events").get() as { sealed: Uint8Array }).sealed).toString("latin1");
    raw.close();
    expect(one.bytes()).toContain(sealed);
    for (const { id } of one.run()) one.box.store.finished(id);
    expect(one.bytes()).not.toContain(sealed);
  });

  it.skipIf(process.platform === "win32")("is the server's alone to read", () => {
    const { dir, send } = world();
    send(order());
    for (const file of readdirSync(dir)) expect(statSync(join(dir, file)).mode & 0o077, file).toBe(0);
  });

  it("is refused when a newer DmzBot wrote it", () => {
    const one = world();
    one.box.store.close();
    const raw = new DatabaseSync(join(one.dir, CHANNELS_DB_FILE));
    raw.exec("PRAGMA user_version = 99");
    raw.close();
    expect(() => openEventChannels(one.dir)).toThrow(/newer/);
  });
});

describe("a file an earlier version wrote", () => {
  const OLD = readFileSync(new URL("../testing/fixtures/event-channels-schema-1.sql", import.meta.url), "utf8");

  it("is started over, empty, and works, with its key or without it", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const keyed of [true, false]) {
      const one = world(), file = join(one.dir, CHANNELS_DB_FILE);
      one.box.store.close();
      for (const name of readdirSync(one.dir)) if (name.startsWith(CHANNELS_DB_FILE) || !keyed) rmSync(join(one.dir, name));
      const old = new DatabaseSync(file);
      old.exec(OLD);
      old.close();
      one.restart();
      expect([one.box.store.list(), one.box.store.keyLost]).toEqual([[], false]);
      expect(one.bytes()).not.toContain("p_author");
      one.box.id = one.box.store.create(one.revision()).id;
      one.box.store.newSecret(one.box.id, "secret");
      one.box.store.setState(one.box.id, "on");
      one.send(order());
      expect(one.run()).toHaveLength(1);
      one.restart();
      expect(one.box.store.list().map(({ id }) => id)).toEqual([one.box.id]);
    }
    expect(warned.mock.calls.map(([line]) => line)).toEqual(Array(2).fill(expect.stringMatching(/started over.*1 channel/)));
    warned.mockRestore();
  });

  it("has a version of its own for each shape: a change of the tables takes a new number", () => {
    const one = world(), raw = new DatabaseSync(join(one.dir, CHANNELS_DB_FILE), { readOnly: true });
    const shape = (raw.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name").all() as { sql: string }[]).map(({ sql }) => sql.replace(/\s+/g, " ")).join("\n"), { user_version } = raw.prepare("PRAGMA user_version").get() as { user_version: number };
    raw.close();
    // `revisions.unit` came in under 3: it is added where absent, so no channel is lost (group-owner.test.ts). So did `unconfirmed`, in two tables, and `conversations.ended_by`.
    expect([user_version, createHash("sha256").update(shape).digest("hex").slice(0, 16)]).toEqual([3, "4dd5c30de643d025"]);
  });
});

describe("a key that is gone", () => {
  const broken: [string, (path: string) => void][] = [
    ["missing", (path) => rmSync(path)], ["damaged", (path) => writeFileSync(path, "garbage")], ["another one", (path) => writeFileSync(path, "ab".repeat(32))],
  ];
  it.each(broken)("(%s) pauses the channels and lets the server start", (_what, harm) => {
    const one = world(), key = join(one.dir, CHANNELS_KEY_FILE);
    one.send(order());
    one.box.store.close();
    harm(key);
    one.box.store = openEventChannels(one.dir, { now: () => one.clock.now });
    open.push(one.box.store);
    expect(one.box.store.keyLost).toBe(true);
    expect(one.box.store.get(one.box.id)).toMatchObject({ state: "paused", pausedReason: "key-lost" });
    expect(one.box.store.secret(one.box.id, "secret")).toBeNull();
    expect(() => one.box.store.setState(one.box.id, "on")).toThrow();
    expect(one.run()).toEqual([]);
  });

  it("is replaced by a new secret, which counts what was lost; put back first, it loses nothing", () => {
    const one = world(), key = join(one.dir, CHANNELS_KEY_FILE), kept = readFileSync(key);
    one.send(order());
    one.box.store.close();
    rmSync(key);
    openEventChannels(one.dir).close();
    expect(existsSync(key)).toBe(false);
    writeFileSync(key, kept);
    one.restart();
    expect(one.box.store.keyLost).toBe(false);
    one.box.store.setState(one.box.id, "on");
    expect(one.run()).toHaveLength(1);
    one.send(order({ id: 8 }));
    one.box.store.close();
    rmSync(key);
    one.box.store = openEventChannels(one.dir, { now: () => one.clock.now });
    open.push(one.box.store);
    const secret = one.box.store.newSecret(one.box.id, "secret");
    expect(one.box.store.secret(one.box.id, "secret")).toBe(secret);
    expect(one.box.store.trail(one.box.id)).toContainEqual(expect.objectContaining({ effect: "lost", why: "key-lost" }));
    one.box.store.setState(one.box.id, "on");
    expect(one.send(order({ id: 8 })).results).toEqual([{ effect: "wake", why: null }]);
  });
});

describe("time", () => {
  it("closes a subject nothing touched, once, and the next event opens another", () => {
    const { send, box, clock, run } = world();
    send(order({ assigneeId: "9" }));
    clock.now += 168 * HOUR - 1;
    expect(box.store.sweep().closed).toEqual([]);
    clock.now += 1;
    expect(box.store.sweep().closed).toMatchObject([{ channel: box.id }]);
    expect(box.store.sweep().closed).toEqual([]);
    send(order());
    expect(run()).toHaveLength(1);
  });

  it("closes it at its hour even before anyone sweeps", () => {
    const { send, clock } = world();
    send(order({ assigneeId: "9" }));
    clock.now += 168 * HOUR;
    expect(send(order()).results).toEqual([{ effect: "wake", why: null }]);
  });

  it("never closes one the flow says never to", () => {
    const { send, box, clock } = world("work-orders", (node) => { node("order").idleHours = "never"; });
    send(order({ assigneeId: "9" }));
    clock.now += 400 * DAY;
    expect(box.store.sweep().closed).toEqual([]);
    expect(send(note("oi")).results).toEqual([{ effect: "ignored", why: "silenced" }]);
  });

  it("keeps the log and closed subjects for ninety days", () => {
    const { send, box, clock, dir } = world();
    send(order({ status: "closed" }));
    clock.now += 90 * DAY;
    box.store.sweep();
    expect(box.store.trail(box.id)).toHaveLength(1);
    clock.now += 1;
    box.store.sweep();
    expect(box.store.trail(box.id)).toEqual([]);
    const raw = new DatabaseSync(join(dir, CHANNELS_DB_FILE), { readOnly: true });
    expect(raw.prepare("SELECT count(*) AS n FROM subjects").get()).toEqual({ n: 0 });
    raw.close();
  });
});

describe("deleting", () => {
  it("takes the channel with everything of it, or only what it remembers, and no other channel's", () => {
    const { box, revision, send, dir } = world(), other = box.store.create(revision()).id;
    send(order());
    box.store.delete(box.id, "history");
    expect(box.store.get(box.id)).not.toBeNull();
    expect([box.store.trail(box.id), box.store.nextDue()]).toEqual([[], null]);
    send(order());
    box.store.delete(box.id, "channel");
    expect(box.store.get(box.id)).toBeNull();
    expect(box.store.list().map(({ id }) => id)).toEqual([other]);
    const raw = new DatabaseSync(join(dir, CHANNELS_DB_FILE), { readOnly: true });
    for (const table of ["subjects", "batches", "batch_events", "receipts", "trail", "releases", "samples"]) expect(raw.prepare(`SELECT count(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    raw.close();
  });
});

describe("a subject's conversation", () => {
  const opened = (one: ReturnType<typeof world>, thread: string) => {
    one.send(order());
    const [batch] = one.run();
    one.box.store.conversations.opened({ thread, bot: "a", channel: one.box.id, subject: batch!.subject });
    one.box.store.finished(batch!.id);
    return batch!.subject!;
  };

  it("is known after a restart, and ends in the same write as its subject", () => {
    const one = world(), subject = opened(one, "t1");
    one.restart();
    expect(one.box.store.conversations.current(one.box.id, subject)).toEqual({ thread: "t1", bot: "a" });
    one.send(order({ status: "closed" }));
    one.restart();
    expect(one.box.store.conversations.current(one.box.id, subject)).toBeNull();
    expect(one.box.store.conversations.ended()).toEqual([{ thread: "t1", bot: "a", event: "OrderChanged" }]);
    one.box.store.conversations.settled("t1");
    expect(one.box.store.conversations.ended()).toEqual([]);
  });

  it("ends with a key that is gone, since no event finds its subject again", () => {
    const one = world();
    opened(one, "t1");
    one.box.store.close();
    rmSync(join(one.dir, CHANNELS_KEY_FILE));
    one.restart();
    expect(one.box.store.conversations.ended()).toEqual([]);
    one.box.store.newSecret(one.box.id, "secret");
    expect(one.box.store.conversations.ended()).toEqual([{ thread: "t1", bot: "a" }]);
  });

  it("is listed for its channel, to be deleted with the history, and ends with either delete", () => {
    for (const what of ["history", "channel"] as const) {
      const one = world();
      opened(one, "t1");
      expect(one.box.store.conversations.of(one.box.id)).toEqual([{ thread: "t1", bot: "a" }]);
      one.box.store.delete(one.box.id, what);
      expect(one.box.store.conversations.ended(), what).toEqual([{ thread: "t1", bot: "a" }]);
    }
  });
});

describe("what a person's screen reads of a channel", () => {
  it("is its log a page at a time, newest first, by the id of the last line read", () => {
    const { box, send } = world();
    for (let at = 0; at < 5; at++) send(order({ id: at }));
    const first = box.store.trailPage(box.id, null, 2), second = box.store.trailPage(box.id, first.lines.at(-1)!.id, 2), last = box.store.trailPage(box.id, second.lines.at(-1)!.id, 2);
    expect([first, second, last].map(({ lines, more }) => [lines.length, more])).toEqual([[2, true], [2, true], [1, false]]);
    const ids = [first, second, last].flatMap(({ lines }) => lines.map(({ id }) => id));
    expect(ids).toEqual([...ids].sort((left, right) => right - left));
    expect(Object.keys(first.lines[0]!).sort()).toEqual(["at", "count", "effect", "id", "signal", "why"]);
  });

  it("is the last 24 hours in numbers, and nothing older", () => {
    const { box, clock, send } = world();
    send(order());
    clock.now += 25 * 3_600_000;
    send(order({ id: 8 }));
    box.store.setState(box.id, "watching");
    send(order({ id: 9 }));
    send({ event: "Unknown", eventId: "u1" });
    expect(box.store.day(box.id)).toMatchObject({ woke: 1, wouldWake: 1, held: 0, heldWhy: null });
  });

  it("is how many events its sample has, and since when", () => {
    const { box, clock } = world(), { id } = box.store.create({ flow: load("work-orders"), slots: {}, log: true, by: "p_author" });
    expect(box.store.sampled(id)).toBeNull();
    const since = clock.now;
    box.store.collect(id, { body: order(), header: () => undefined });
    clock.now += 60_000;
    box.store.collect(id, { body: order(), header: () => undefined });
    expect(box.store.sampled(id)).toEqual({ since, events: 2 });
    clock.now += 24 * 3_600_000;
    expect(box.store.sampled(id)).toBeNull();
  });
});

it("answers for a channel from then on whoever turned it on", () => {
  const { box } = world();
  box.store.setState(box.id, "paused");
  expect(box.store.get(box.id)!.author).toBe("p_author");
  box.store.setState(box.id, "on", undefined, "p_other");
  expect(box.store.get(box.id)!.author).toBe("p_other");
});

describe("whoever changes what a channel does", () => {
  function owned(taking: (by: string) => { unpause?: boolean } = () => ({})) {
    const taken: [string, string][] = [], { box, revision } = world(undefined, undefined, { authorship: { taking: (_channel, _after, by) => taking(by), taken: ({ author }, previous) => { taken.push([previous, author]); } } });
    return { store: box.store, id: box.id, revision, taken, author: () => box.store.get(box.id)!.author };
  }

  it("answers for it from then on, and saving the same leaves it as it was", () => {
    const one = owned();
    one.store.revise(one.id, 1, one.revision({ by: "p_other" }));
    expect([one.author(), one.taken]).toEqual(["p_author", []]);
    one.store.revise(one.id, 2, one.revision({ by: "p_other", log: false }));
    expect([one.author(), one.taken]).toEqual(["p_other", [["p_author", "p_other"]]]);
    one.store.setState(one.id, "on", undefined, "p_author");
    one.store.setState(one.id, "paused");
    expect([one.author(), one.taken.at(-1), one.taken.length]).toEqual(["p_author", ["p_other", "p_author"], 2]);
  });

  it("changes nothing when they may not answer for it, or when it changed meanwhile", () => {
    const one = owned(() => { throw Object.assign(new Error("no"), { status: 403 }); });
    expect(() => one.store.revise(one.id, 1, one.revision({ by: "p_other", log: false }))).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => one.store.revise(one.id, 7, one.revision({ by: "p_other", log: false }))).toThrow(expect.objectContaining({ status: 409 }));
    expect(one.store.get(one.id)).toMatchObject({ revision: 1, author: "p_author", log: true });
    expect(one.taken).toEqual([]);
  });

  it("leaves a channel paused for its former author to be turned on by a person", () => {
    const one = owned(() => ({ unpause: true }));
    one.store.setState(one.id, "paused", "author-inactive");
    one.store.revise(one.id, 1, one.revision({ by: "p_other", log: false }));
    expect(one.store.get(one.id)).toMatchObject({ state: "paused", pausedReason: null, author: "p_other" });
  });
});

it("hands over every secret kept for a channel's calls, whatever address each is for", () => {
  const { box } = world();
  box.store.setCallSecret(box.id, "one", "https://a.example.com", "olive");
  box.store.setCallSecret(box.id, "two", "https://b.example.com", "sardine");
  expect(box.store.callSecrets(box.id).toSorted()).toEqual(["olive", "sardine"]);
  expect(box.store.callSecret(box.id, "one", "https://b.example.com")).toBeNull();
});
