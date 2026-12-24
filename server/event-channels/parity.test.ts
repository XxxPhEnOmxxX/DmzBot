// What a service of its own did for one system, done by a flow alone: one test for each line of the parity table in the
// channel's spec that the channel's core answers for. The words here are nobody's trade.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { createIntake } from "./intake.ts";
import { CHANNELS_DB_FILE, openEventChannels } from "./store.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/shared-inbox.json", import.meta.url), "utf8")) as FlowDocument;
const cleanup: (() => unknown)[] = [];
afterEach(() => { for (const undo of cleanup.splice(0).toReversed()) undo(); });

const ALLOWED = "+00 (00) 0000-0001";
let tick = 0;
type Record7 = { id?: number; status?: string; holderId?: number | null; sectorId?: number; phone?: string };
const record = (more: Record7 = {}) => ({ id: 7, status: "open", holderId: null, sectorId: 10, phone: ALLOWED, ...more });

function world() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-parity-")), clock = { now: Date.UTC(2026, 11, 23, 12) };
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const store = openEventChannels(dir, { now: () => clock.now }), intake = createIntake(store);
  cleanup.push(() => store.close());
  const { id } = store.create({ flow, slots: {}, log: true, by: "p_author" });
  store.newSecret(id, "secret");
  store.setState(id, "on");
  const send = (body: unknown) => intake.take(id, { body, header: () => undefined }).results.map(({ effect, why }) => (why ? `${effect}: ${why}` : effect)).join();
  const at = () => new Date(clock.now).toISOString();
  const note = (text: string, more: Record7 = {}, own: object = {}) => send({ event: "NoteAdded", sentAt: at(), note: { id: `n${++tick}`, text, origin: "outside", createdAt: at(), record: record(more), ...own } });
  const change = (more: Record7 = {}, changeId = `c${++tick}`) => send({ event: "RecordChanged", sentAt: at(), changeId, record: { ...record(more), updatedAt: at() } });
  /** Lets the wait pass and hands each notice over, as the queue does when its turn starts. */
  const turns = (ms = 4_000) => {
    clock.now += ms;
    return store.due().ready.map(({ id: batch, slot }) => { store.queued(batch, batch); return { run: batch, slot, said: store.start(batch)!.events.map(({ fields }) => fields.find((one) => one.name === "said")).map((one) => (one && "value" in one ? one.value : null)) }; });
  };
  const bytes = () => readdirSync(dir).filter((file) => file.startsWith(CHANNELS_DB_FILE)).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("");
  return { store, id, clock, send, note, change, turns, bytes };
}

describe("one flow in place of a service", () => {
  it("serves several sectors at one address, and wakes nobody for a sector with no bot", () => {
    const { note, turns } = world();
    expect([note("one"), note("two", { id: 8, sectorId: 20 }), note("three", { id: 9, sectorId: 99 })]).toEqual(["wake", "wake", "ignored: no-destination"]);
    expect(turns().map(({ slot }) => slot)).toEqual(["first-sector", "second-sector"]);
  });

  it("wakes for what someone outside wrote, and for no other origin", () => {
    const { note, change, turns } = world();
    expect(note("mine", {}, { origin: "inside" })).toMatch(/^ignored/);
    expect(note("odd", {}, { origin: "elsewhere" })).toMatch(/^unexpected/);
    expect(change()).toMatch(/^ignored/);
    expect(turns()).toEqual([]);
  });

  it("leaves a record someone took or closed, also when the event that says so is a repeat", () => {
    const { note, change, turns } = world();
    expect(change({ holderId: 3 }, "same")).toBe("state");
    expect(note("still there?")).toBe("ignored: silenced");
    expect(change({ holderId: 3 }, "same")).toBe("state: repeated");
    expect(change({ status: "done" })).toBe("state");
    expect(turns()).toEqual([]);
  });

  it("takes a record that moves to the other sector's bot", () => {
    const { note, turns, store } = world();
    note("first");
    const [first] = turns();
    store.finished(first!.run);
    note("moved", { sectorId: 20 });
    expect(turns()).toMatchObject([{ slot: "second-sector", said: ["moved"] }]);
  });

  it("gathers what comes within the wait, and what comes during a turn into the next one", () => {
    const { note, turns, store, clock } = world();
    for (const text of ["a", "b", "c"]) { note(text); clock.now += 1_000; }
    const [first, ...more] = turns();
    expect([first!.said, more]).toEqual([["a", "b", "c"], []]);
    note("d");
    note("e");
    store.finished(first!.run);
    expect(turns()).toMatchObject([{ said: ["d", "e"] }]);
  });

  it("looks again before it wakes: taken during the wait, nobody is", () => {
    const { note, change, turns } = world();
    expect(note("hello")).toBe("wake");
    expect(change({ holderId: 3 })).toBe("state");
    expect(turns()).toEqual([]);
  });

  it("tells a repeat by its type and id, and keeps two types that share an id apart", () => {
    const { note, change, turns } = world();
    expect([note("hi", {}, { id: "x1" }), note("hi", {}, { id: "x1" })]).toEqual(["wake", "ignored: repeated"]);
    expect(change({ holderId: 3 }, "x1")).toBe("state");
    expect(turns()).toEqual([]);
  });

  it("holds what passes the limit of a destination for a minute, and tells the other one apart", () => {
    const { note, turns } = world();
    for (const id of [1, 2, 3]) note(`r${id}`, { id });
    note("other", { id: 4, sectorId: 20 });
    expect(turns().map(({ said }) => said[0])).toEqual(["r1", "r2", "other"]);
    expect(turns(60_000).map(({ said }) => said[0])).toEqual(["r3"]);
  });

  it("stops with one button, and still learns who took what", () => {
    const { note, change, turns, store, id } = world();
    store.setState(id, "paused");
    expect([note("while off"), change({ holderId: 3 })]).toEqual(["ignored: paused", "state"]);
    store.setState(id, "on");
    expect(note("after")).toBe("ignored: silenced");
    expect(turns()).toEqual([]);
  });

  it("answers only the numbers on the list, however each side writes them", () => {
    const { note } = world();
    expect([note("a", { phone: "0000000000 01" }), note("b", { id: 8, phone: "+00 00 0000 0002" }), note("c", { id: 9, phone: "+00 (00) 0000-0003" })].map((one) => one.split(":")[0])).toEqual(["wake", "wake", "ignored"]);
  });

  it("logs no word, number or record, and collects only names and types", () => {
    const { note, turns, store, id, bytes } = world();
    note("sardine and olive");
    const [first] = turns();
    store.finished(first!.run);
    expect(JSON.stringify(store.trail(id))).not.toMatch(/sardine|0000-0001/);
    expect(bytes()).not.toContain("sardine");
    const draft = store.create({ flow, slots: {}, log: true, by: "p_author" }).id;
    store.newSecret(draft, "secret");
    store.collect(draft, { body: { event: "NoteAdded", note: { text: "sardine and olive", record: record() } }, header: () => undefined });
    expect(JSON.stringify(store.samples(draft))).toContain("note.text");
    expect(JSON.stringify(store.samples(draft))).not.toMatch(/sardine|0000-0001/);
  });
});
