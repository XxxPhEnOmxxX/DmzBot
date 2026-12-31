import { rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import { createMessengerSource } from "../host/messenger-source.ts";
import type { Signal, SignalEffect } from "./signal-contract.ts";
import { CHANNELS_DB_FILE, openEventChannels, type SlotAnswers } from "./store.ts";
import { DAY, type Edit, HOUR, MINUTE, order, south, values, world } from "./testing/inside-world.ts";
import { pollWorld } from "./testing/poll-world.ts";

describe("an event a bot returns", () => {
  it("goes by the same rules, and wakes where they say once the turn ends", () => {
    const { box, begun, emit, run } = world(), first = begun();
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "woke", slot: "south-team" });
    box.store.finished(first.id);
    const [next, ...rest] = run(0);
    expect(rest).toEqual([]);
    expect(next).toMatchObject({ slot: "south-team", node: "call", subject: first.subject, events: [{ type: "hand_over", at: "2026-12-22T12:00:05.000Z" }] });
  });

  it("brings what the bot said, and the last known value of what else the destination asks for, marked", () => {
    const { begun, emit, run } = world(), first = begun();
    emit(first.subject, "hand_over", south);
    expect(run(0)[0]!.events[0]!.fields).toEqual([{ name: "order", value: "7", kept: true }, { name: "status", value: "new", kept: true }, { name: "note", value: "Falta a peça" }]);
  });

  it("never brings a personal value the bot did not say, not even what tells the subject", () => {
    const { begun, emit, run, bytes } = world((node) => { node("in").fields.order.personal = true; }), first = begun();
    emit(first.subject, "hand_over", south);
    expect(run(0)[0]!.events[0]!.fields.map(({ name }) => name)).toEqual(["status", "note"]);
    expect(bytes()).not.toContain("Falta a peça");
  });

  it("never proves where a number came from, though the run is told it", () => {
    const { box, begun, emit, run } = world((node) => { node("in").fields.note.personal = true; }), first = begun();
    emit(first.subject, "hand_over", { ...south, summary: "+5511987654321" });
    const [woke] = run(0);
    expect(woke!.events[0]!.fields).toContainEqual({ name: "note", value: "+5511987654321" });
    const mandate: Mandate = { classes: ["send-pay"], native: "refused", outside: "refuse", writeOutside: { to: "patients", reason: "they asked", source: { kind: "event", field: "note" }, perDay: 15 } };
    const source = createMessengerSource({ mandate: () => mandate, runOf: () => ({ id: woke!.id, channel: box.id }), events: (id) => box.store.events(id), answered: () => [], changed: () => false });
    expect(source({ botId: "bot", threadId: "t", generation: "g" }, box.id, "+5511987654321")).toBe("not-in-source");
  });

  it("is not read by a rule with a value it did not bring", () => {
    const { begun, emit } = world((node, flow) => { node("rules").cases = node("rules").cases.filter(({ port }: { port: string }) => port !== "over"); flow.links = flow.links.filter(([from]) => from !== "rules.over"); }), first = begun();
    expect(emit(first.subject, "finished")).toEqual({ is: "ignored", why: "no-case" });
  });

  it("changes the state as any other, and says so", () => {
    const { box, begun, emit, send } = world(), first = begun();
    expect(emit(first.subject, "hush")).toEqual({ is: "state", set: "silenced" });
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "ignored", why: "silenced" });
    expect(send(order()).results).toEqual([{ effect: "ignored", why: "silenced" }]);
    expect(box.store.nextDue()).toBeNull();
  });

  it.each([
    ["a type nobody declared", "gone", {}, { why: "not-declared" }],
    ["a type from outside", "OrderChanged", {}, { why: "not-declared" }],
    ["a type only the server makes", "broke", {}, { why: "not-declared" }],
    ["a field that is not there", "hand_over", { team: "south", region: "x" }, { why: "unknown-field", field: "region" }],
    ["one of every object", "hand_over", { team: "south", constructor: "x" }, { why: "unknown-field", field: "constructor" }],
    ["no value where one is needed", "hand_over", { summary: "x" }, { why: "missing-field", field: "team" }],
    ["an empty one", "hand_over", { team: "" }, { why: "missing-field", field: "team" }],
    ["a value of another kind", "hand_over", { team: "a b" }, { why: "bad-value", field: "team" }],
    ["a text too long", "hand_over", { team: "south", summary: "x".repeat(501) }, { why: "too-long", field: "summary" }],
  ])("is refused with %s, and costs nothing", (_what, type, fields, why) => {
    const { box, begun, emit } = world((node) => { node("order").internalPerDay = 1; }), first = begun();
    expect(emit(first.subject, type, fields as Record<string, unknown>)).toEqual({ is: "refused", ...why });
    expect(emit(first.subject, "hand_over", { ...south, summary: "x".repeat(500) })).toMatchObject({ is: "woke" });
    expect(box.store.trail(box.id).filter(({ signal }) => signal)).toHaveLength(1);
  });

  it("neither opens a subject nor opens one again, by a rule or for being idle", () => {
    const { box, begun, emit, send, clock } = world((node) => { node("order").idleHours = 1; }), first = begun();
    expect(emit("nobody", "hand_over", south)).toEqual({ is: "refused", why: "no-subject" });
    box.store.finished(first.id);
    clock.now += 2 * HOUR;
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "refused", why: "closed" });
    const again = begun();
    send(order({ status: "closed" }));
    expect(emit(again.subject, "hand_over", south)).toEqual({ is: "refused", why: "closed" });
  });

  it("is refused by a channel that is off, and only tried by one that watches", () => {
    const { box, begun, emit } = world(), first = begun();
    box.store.setState(box.id, "watching");
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "would-wake", slot: "south-team" });
    box.store.setState(box.id, "paused");
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "refused", why: "channel-off" });
    box.store.setState(box.id, "on");
    expect(box.store.nextDue()).toBeNull();
    expect(box.store.emit({ by: "bot", channel: "ch_gone", subject: "s", thread: "t", run: "r", id: "1", type: "hand_over", fields: {} }).effect).toEqual({ is: "refused", why: "channel-off" });
  });

  it("is refused once the step its subject entered at is gone or has another name", () => {
    const { begun, emit, revise } = world(), first = begun();
    revise((node, flow) => { node("order").id = "ticket"; flow.links = flow.links.map(([from, to]) => [from === "order" ? "ticket" : from, to === "order" ? "ticket" : to]); });
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "refused", why: "no-subject" });
  });

  it("counts once however often it is sent, and never for one from outside with its id", () => {
    const { box, begun, emit, send } = world((node) => { node("order").internalPerDay = 2; }), first = begun();
    for (const is of ["woke", "repeated", "repeated"]) expect(emit(first.subject, "hand_over", south, "same")).toMatchObject({ is });
    box.store.finished(first.id);
    expect(send(order({}, "same")).results).toEqual([{ effect: "wake", why: null }]);
  });

  it("from outside with a name from inside is a type nobody declared", () => {
    expect(world().send({ ...order(), event: "hand_over" }).results).toEqual([{ effect: "ignored", why: "other-type" }]);
  });

  it("is in the log by its origin, with no value of it", () => {
    const { box, begun, emit } = world(), first = begun();
    emit(first.subject, "hand_over", south);
    expect(box.store.trail(box.id)[0]).toMatchObject({ effect: "wake", signal: "bot", node: "call", slot: "south-team" });
    expect(box.store.trailPage(box.id, null, 1).lines[0]).toMatchObject({ signal: "bot" });
    expect(JSON.stringify(box.store.trail(box.id))).not.toContain("peça");
  });

  it("goes in whole or not at all", () => {
    const { box, begun, signal } = world(), first = begun(), one = signal(first.subject, "hand_over", south);
    const spoiled = { ...one, get fields(): Record<string, unknown> { throw new Error("lost"); } };
    expect(() => box.store.emit(spoiled as Signal)).toThrow("lost");
    expect(box.store.emit(one).effect).toMatchObject({ is: "woke" });
  });
});

describe("a turn that no longer has the subject", () => {
  const refused = { is: "refused", why: "not-yours" }, events = [["hand_over", { team: "north" }], ["hand_over", south], ["hush", {}], ["finished", {}]] as const;

  it("is refused whatever it sends once it gave the subject away, and that costs nothing", () => {
    for (const [type, fields] of events) {
      const one = world((node) => { node("order").internalPerDay = 2; }), first = one.begun(), again = one.signal(first, type, fields);
      one.emit(first, "hand_over", south);
      expect([one.box.store.emit(again).effect, one.box.store.emit(again).effect], type).toEqual([refused, refused]);
      one.box.store.finished(first.id);
      const [next] = one.run(0);
      expect(next).toMatchObject({ slot: "south-team", events: [{ type: "hand_over" }] });
      expect(one.emit(next!, "hand_over", { team: "north" })).toEqual({ is: "woke", slot: "north-team" });
    }
  });

  it("still hears that the event which gave it away was taken", () => {
    const one = world(), first = one.begun();
    one.emit(first, "hand_over", south, "same");
    expect(one.emit(first, "hand_over", south, "same")).toEqual({ is: "repeated" });
  });

  it("is refused once a rule sent an event from outside to another destination", () => {
    const one = world(), first = one.begun();
    one.send(order());
    expect(one.emit(first, "finished")).not.toEqual(refused);
    one.send(order({ region: "south" }));
    for (const [type, fields] of events) expect(one.emit(first, type, fields), type).toEqual(refused);
    one.box.store.finished(first.id);
    expect(one.run()).toMatchObject([{ slot: "south-team" }]);
  });

  it("is refused while the next one goes on, and after it ended itself", () => {
    for (const conversation of ["per-subject", "per-event"]) {
      const one = world((node) => { node("order").conversation = conversation; }), first = one.begun();
      one.emit(first, "hand_over", south);
      const [next] = one.run(0);
      expect(one.emit(first, "hush"), conversation).toEqual(refused);
      one.box.store.finished(first.id);
      expect(one.emit(first, "hush"), conversation).toEqual(refused);
      expect(one.emit(next!, "hush"), conversation).toEqual({ is: "state", set: "silenced" });
    }
  });

  it("is refused when a pause dropped the notice of whom it gave the subject to", () => {
    const one = world(), first = one.begun();
    one.emit(first, "hand_over", south);
    one.box.store.setState(one.box.id, "paused");
    one.box.store.setState(one.box.id, "on");
    expect(one.emit(first, "hush")).toEqual(refused);
  });

  it("is not one a failure woke, though the subject is another's", () => {
    const one = world(), first = one.begun();
    one.emit(first, "hand_over", south);
    one.box.store.finished(first.id);
    one.box.store.finished(one.run(0)[0]!.id, "failed");
    const [reserve] = one.run(0);
    expect(reserve!.slot).toBe("backup");
    expect(one.emit(reserve!, "hand_over", { team: "north" })).toEqual({ is: "woke", slot: "north-team" });
  });

  it("is refused from a conversation that is not of the subject", () => {
    const one = world(), first = one.begun(), other = one.begun({ id: 8 });
    expect(one.emit({ ...first, thread: other.thread }, "hush")).toEqual(refused);
    expect(one.emit({ ...first, id: other.id }, "hush")).toEqual(refused);
    expect(one.emit({ ...first, thread: "none" }, "hush")).toEqual(refused);
  });
});

describe("a turn that goes on after its run ended, as for a card answered later", () => {
  const refused = { is: "refused", why: "not-yours" };
  /** An order whose turn in north ended well. */
  const over = (edit?: Edit) => { const one = world(edit), first = one.begun(); one.box.store.finished(first.id); return { one, first }; };

  it("may still give the subject away, once", () => {
    const { one, first } = over();
    expect(one.emit(first, "hand_over", south)).toEqual({ is: "woke", slot: "south-team" });
    expect(one.emit(first, "hush")).toEqual(refused);
    expect(one.run(0)).toMatchObject([{ slot: "south-team", events: [{ type: "hand_over" }] }]);
    expect(one.emit(first, "hush")).toEqual(refused);
  });

  it("may give it to its own destination, which makes nobody its owner", () => {
    const { one, first } = over();
    expect(one.emit(first, "hand_over", { team: "north" })).toMatchObject({ is: "woke", slot: "north-team" });
    one.box.store.finished(one.run(0)[0]!.id);
    one.send(order({ region: "south" }));
    expect(one.run()).toMatchObject([{ slot: "south-team" }]);
  });

  it("is refused once another has the subject, or is next to", () => {
    const { one, first } = over();
    one.send(order({ region: "south" }));
    expect(one.emit(first, "hush")).toEqual(refused);
    one.box.store.finished(one.run()[0]!.id);
    expect(one.emit(first, "hush")).toEqual(refused);
  });

  it("is refused once the subject closed, also if it opened anew", () => {
    const { one, first } = over();
    one.send(order({ status: "closed" }));
    expect(one.emit(first, "hush")).toEqual({ is: "refused", why: "closed" });
    one.begun();
    expect(one.emit(first, "hush")).toEqual(refused);
  });

  it("is refused for a run that is yet to begin again", () => {
    const one = world(), first = one.begun();
    one.send(order());
    for (const { id } of one.due().ready) one.box.store.queued(id, "next");
    expect(one.emit({ ...first, id: "next" }, "hush")).toEqual(refused);
  });

  it("is refused in a conversation of one event alone, and in one of another subject", () => {
    const { one, first } = over((node) => { node("order").conversation = "per-event"; });
    expect(one.emit(first, "hush")).toEqual(refused);
    const same = over(), other = same.one.begun({ id: 8 });
    expect(same.one.emit({ ...same.first, thread: other.thread }, "hush")).toEqual(refused);
  });
});

describe("the conversation of a subject", () => {
  it("knows the destination of its last turn", () => {
    const one = world(), first = one.begun(), slotOf = () => new DatabaseSync(join(one.dir, CHANNELS_DB_FILE), { readOnly: true }).prepare("SELECT slot FROM conversations WHERE ended IS NULL").all().map(({ slot }) => slot);
    expect(slotOf()).toEqual(["north-team"]);
    one.emit(first, "hand_over", south);
    one.run(0);
    one.box.store.start(first.id);
    expect(slotOf()).toEqual(["south-team"]);
  });
});

describe("a destination with nobody who can answer", () => {
  it("takes nothing, and the subject stays as it was", () => {
    const { box, begun, emit } = world(undefined, { answers: (_channel, slot) => slot !== "south-team" }), first = begun();
    expect(emit(first.subject, "hand_over", south)).toEqual({ is: "nobody", slot: "south-team" });
    expect(box.store.trail(box.id)[0]).toMatchObject({ effect: "ignored", why: "nobody", signal: "bot", slot: "south-team" });
    expect(box.store.nextDue()).toBeNull();
  });
});

describe("the limit of events from inside", () => {
  /** Hands over and back, each in a turn of its own, as a loop would. */
  const loop = (one: ReturnType<typeof world>, first: { id: string; subject: string | null }, times: number) => {
    let turn = first, effect: SignalEffect | null = null;
    for (let at = 0; at < times; at++) {
      effect = one.emit(turn.subject, "hand_over", { team: at % 2 ? "north" : "south" });
      one.box.store.finished(turn.id);
      turn = one.run(MINUTE)[0] ?? turn;
    }
    return { turn, effect: effect! };
  };

  it("holds the eleventh notice of a subject in 24 hours, tells whoever sent it, and lets it go after", () => {
    const one = world(), { box, clock } = one, first = one.begun(), began = clock.now;
    expect(loop(one, first, 10).effect).toMatchObject({ is: "woke" });
    const { effect } = loop(one, first, 1);
    expect(effect).toEqual({ is: "held", slot: "south-team", until: began + DAY, why: "inside" });
    expect(box.store.trail(box.id)[0]).toMatchObject({ effect: "held", why: "inside", signal: "bot" });
    expect(box.store.nextDue()).toBe(began + DAY);
    one.restart();
    expect(one.due(began + DAY - 1 - clock.now)).toMatchObject({ ready: [], held: [] });
    expect(one.run(1)).toMatchObject([{ slot: "south-team" }]);
  });

  it("is the flow's own, looked at again when the flow changes", () => {
    const edit = (perDay: number): Edit => (node) => { node("order").internalPerDay = perDay; }, one = world(edit(1)), first = one.begun();
    expect(loop(one, first, 2).effect).toMatchObject({ is: "held", why: "inside" });
    one.revise((node) => { edit(1)(node, undefined!); node("call").instructions = "Outra coisa."; });
    expect(one.due(0)).toMatchObject({ ready: [], held: [] });
    one.revise(edit(2));
    expect(one.run(0)).toMatchObject([{ slot: "north-team" }]);
  });

  it("holds notices and not states, which end the loop", () => {
    const one = world((node) => { node("order").internalPerDay = 1; }), { turn } = loop(one, one.begun(), 1);
    expect(one.emit(turn.subject, "hush")).toEqual({ is: "state", set: "silenced" });
  });

  it("counts all origins together", () => {
    const one = world((node) => { node("order").internalPerDay = 1; }), first = one.begun();
    one.emit(first.subject, "finished");
    expect(one.box.store.finished(first.id, "failed")!.emitted!.effect).toMatchObject({ is: "held", why: "inside" });
  });

  it("never keeps an event from outside waiting: what was held goes with it", () => {
    const one = world((node) => { node("order").internalPerDay = 1; }), first = one.begun();
    expect(loop(one, first, 2).effect).toMatchObject({ is: "held" });
    one.send(order());
    const [woke] = one.run();
    expect(woke).toMatchObject({ slot: "north-team", events: [{ type: "hand_over" }, { type: "OrderChanged", outside: true }] });
    // Security: a bot wrote the first one, so nothing in it counts as having come from outside.
    expect(woke!.events[0]).not.toHaveProperty("outside");
  });

  it("is one for each subject", () => {
    const one = world((node) => { node("order").internalPerDay = 1; }), other = one.begun({ id: 8 });
    loop(one, one.begun(), 2);
    expect(one.emit(other.subject, "hand_over", south)).toMatchObject({ is: "woke" });
  });
});

describe("a notice held", () => {
  it("is said for any limit of the channel, by whoever sent it and not by the clock too", () => {
    for (const [why, edit] of [
      ["per-day", (_node, flow) => { flow.perDay = 1; }], ["per-subject", (node) => { node("order").perDay = 1; }],
    ] as [string, Edit][]) {
      const one = world(edit), first = one.begun(), at = one.clock.now;
      expect(one.emit(first.subject, "hand_over", south)).toEqual({ is: "held", slot: "south-team", until: at + DAY, why });
      expect(one.due(0).held).toEqual([]);
      expect(one.due(HOUR)).toMatchObject({ ready: [], held: [] });
    }
  });

  it("is said by the clock when the limit was reached only while it waited", () => {
    const one = world((_node, flow) => { flow.perDay = 2; flow.links = flow.links.filter(([from]) => from !== "rules.over").concat([["rules.over", "gather"]]); }), first = one.begun();
    one.clock.now += 1;
    expect(one.emit(first.subject, "hand_over", south)).toMatchObject({ is: "woke" });
    one.send(order({ id: 8 }));
    one.box.store.finished(first.id);
    const { ready, held } = one.due();
    expect([ready.length, held.map(({ why }) => why)]).toEqual([1, ["per-day"]]);
  });

  it("is said when others already wait for the room there is", () => {
    const one = world((node) => { node("call").perMinute = 1; node("gather").ms = 0; }), first = one.begun(), other = one.begun({ id: 8, region: "south" });
    one.clock.now += MINUTE;
    expect(one.emit(first.subject, "hand_over", south)).toMatchObject({ is: "woke" });
    expect(one.emit(other.subject, "hand_over", south)).toMatchObject({ is: "held", why: "per-minute" });
  });
});

describe("the end of a run", () => {
  it("that failed makes the flow's event of it, with what the subject last had", () => {
    const { box, begun, run } = world(), first = begun({ assigneeId: "" });
    expect(box.store.finished(first.id, "failed")).toEqual({ run: first.id, channel: box.id, slot: "north-team", emitted: { effect: { is: "woke", slot: "backup" }, cancelled: [] } });
    expect(box.store.finished(first.id, "failed")).toBeNull();
    const [next] = run(0);
    expect(next).toMatchObject({ slot: "backup", node: "reserve", events: [{ type: "broke", fields: [{ name: "order", value: "7", kept: true }, { name: "status", value: "new", kept: true }, { name: "assignee", value: null, kept: true }] }] });
    expect(box.store.trail(box.id)).toContainEqual(expect.objectContaining({ effect: "wake", signal: "failed", slot: "backup" }));
  });

  it("that did not fail makes none", () => {
    const { box, begun } = world(), first = begun();
    expect(box.store.finished(first.id)).toMatchObject({ emitted: null });
    expect(box.store.nextDue()).toBeNull();
  });

  it("goes in with its event or not at all", () => {
    const answers: SlotAnswers = () => { if (broken) throw new Error("no"); return true; };
    let broken = true;
    const { box, begun } = world(undefined, { answers }), first = begun();
    expect(() => box.store.finished(first.id, "failed")).toThrow("no");
    broken = false;
    expect(box.store.finished(first.id, "failed")).toMatchObject({ emitted: { effect: { is: "woke" } } });
  });

  it("is settled after a stop with its event", () => {
    const one = world(), first = one.begun();
    one.restart();
    expect(one.box.store.recover(() => "failed")).toMatchObject([{ run: first.id, emitted: { effect: { is: "woke", slot: "backup" } } }]);
    expect(one.run(0)).toMatchObject([{ slot: "backup" }]);
    one.restart();
    expect(one.box.store.recover(() => "ended")).toEqual([]);
  });

  it("does not go back to the flow when only a failure woke the turn, and does when one from outside did too", () => {
    const one = world(), first = one.begun();
    one.box.store.finished(first.id, "failed");
    const [again] = one.run(0);
    expect(one.box.store.finished(again!.id, "failed")).toMatchObject({ emitted: null });
    const second = one.begun();
    one.box.store.finished(second.id, "failed");
    one.send(order({ status: "new" }));
    const [both] = one.run();
    expect(both!.events).toHaveLength(2);
    expect(one.box.store.finished(both!.id, "failed")).toMatchObject({ emitted: { effect: { is: "woke" } } });
  });

  it("does not go back to the flow when the turn had already given the subject away", () => {
    const { box, begun, emit, run } = world(), first = begun();
    emit(first.subject, "hand_over", south);
    expect(box.store.finished(first.id, "failed")).toMatchObject({ emitted: null });
    expect(run(0)).toMatchObject([{ slot: "south-team" }]);
  });

  it("makes none where the flow does not take it, the channel is off or there is no subject", () => {
    const none = world((node, flow) => { delete node("in").internal.broke; node("in").fields.what.values = node("in").fields.what.values.filter((one: string) => one !== "broke"); node("rules").cases = node("rules").cases.filter(({ port }: { port: string }) => port !== "failed"); flow.links = flow.links.filter(([from, to]) => from !== "rules.failed" && to !== "reserve"); flow.nodes = flow.nodes.filter(({ id }) => id !== "reserve"); });
    expect(none.box.store.finished(none.begun().id, "failed")).toMatchObject({ emitted: null });
    const off = world(), first = off.begun();
    off.box.store.setState(off.box.id, "paused");
    expect(off.box.store.finished(first.id, "failed")).toMatchObject({ emitted: null });
  });

  it("wakes nobody without a way that names it", () => {
    const { box, begun } = world((node, flow) => { node("rules").cases = node("rules").cases.filter(({ port }: { port: string }) => port !== "failed"); flow.links = flow.links.filter(([from]) => from !== "rules.failed"); flow.nodes = flow.nodes.filter(({ id }) => id !== "reserve"); });
    expect(box.store.finished(begun().id, "failed")).toMatchObject({ emitted: { effect: { is: "ignored", why: "no-case" } } });
  });

  it("knows the fields of outside after a hand-over, and none of them once the subject closed", () => {
    const one = world(), first = one.begun({ assigneeId: "" });
    one.emit(first.subject, "hand_over", south);
    one.box.store.finished(first.id);
    const [second] = one.run(0);
    one.box.store.finished(second!.id, "failed");
    const [third] = one.run(0);
    expect(values(third!.events[0]!.fields)).toEqual({ order: "7", status: "new", assignee: null });
    one.box.store.finished(third!.id);
    const { assigneeId: _gone, ...rest } = order().order;
    for (const close of [() => { one.send(order({ status: "closed" })); }, () => { one.clock.now += 200 * HOUR; }, () => { one.clock.now += 200 * HOUR; one.box.store.sweep(); }]) {
      close();
      one.send({ ...order(), order: rest });
      const [turn] = one.run();
      one.box.store.finished(turn!.id, "failed");
      const [reserve] = one.run(0);
      expect(values(reserve!.events[0]!.fields)).toEqual({ order: "7", status: "new" });
      one.box.store.finished(reserve!.id);
      one.send(order({ assigneeId: "" }));
      for (const { id } of one.run()) one.box.store.finished(id);
    }
  });

  it("does not bring a field marked as personal since it was kept", () => {
    const one = world(), first = one.begun();
    one.revise((node) => { node("in").fields.order.personal = true; });
    one.box.store.finished(first.id, "failed");
    expect(values(one.run(0)[0]!.events[0]!.fields)).toEqual({ status: "new", assignee: null });
  });

  it("knows them after a restart, and nobody reads them in the file", () => {
    const one = world((node) => { node("in").fields.region.path["*"] = "order.region"; }), first = one.begun({ region: "north" });
    one.restart();
    one.box.store.recover(() => "live");
    one.box.store.finished(first.id, "failed");
    expect(values(one.run(0)[0]!.events[0]!.fields)).toMatchObject({ order: "7", status: "new" });
  });
});

describe("a question nobody answered", () => {
  const ask = (one: ReturnType<typeof world>, turn: { id: string; subject: string | null; slot: string }, id = "q", more: object = {}) => {
    one.box.store.questions.open({ thread: "t", id, channel: one.box.id, subject: turn.subject!, slot: turn.slot, bot: "a", run: null, dueAt: one.clock.now + HOUR, ...more });
    return { thread: "t", id };
  };

  it("makes the flow's event of it and leaves, once", () => {
    const one = world(), first = one.begun(), question = ask(one, first);
    one.box.store.finished(first.id);
    one.clock.now += HOUR;
    expect(one.box.store.questions.take(one.clock.now)).toMatchObject([question]);
    expect(one.box.store.expire(question)).toEqual({ effect: { is: "state", set: "closed" }, cancelled: [] });
    expect(one.box.store.expire(question)).toBeNull();
    expect(one.box.store.questions.of("t")).toEqual([]);
    expect(one.box.store.trail(one.box.id)[0]).toMatchObject({ effect: "state", signal: "unanswered" });
  });

  it("is told apart from one of another conversation with the same id", () => {
    const one = world((_node, flow) => { flow.links = flow.links.filter(([from]) => from !== "rules.silence").concat([["rules.silence", "reserve"]]); }), first = one.begun(), here = ask(one, first), there = { ...ask(one, first, "q", { thread: "u" }), thread: "u" };
    one.clock.now += HOUR;
    one.box.store.questions.take(one.clock.now);
    expect(one.box.store.expire(here)!.effect).toMatchObject({ is: "woke", slot: "backup" });
    expect(one.box.store.expire(there)).toBeNull();
    expect(one.box.store.questions.withdrawn()).toMatchObject([{ thread: "u" }]);
  });

  it("is taken back when the subject is given away or closes, and stays when it is only silenced", () => {
    for (const [type, fields, left] of [["hand_over", south, 1], ["hush", {}, 0]] as const) {
      const one = world(), first = one.begun();
      ask(one, first);
      one.emit(first.subject, type, fields);
      expect(one.box.store.questions.withdrawn(), type).toHaveLength(left);
    }
    const closed = world(), first = closed.begun();
    ask(closed, first);
    closed.send(order({ status: "closed" }));
    expect(closed.box.store.questions.withdrawn()).toHaveLength(1);
  });

  it("is taken back when an event from outside goes to another destination, unless each has its own conversation", () => {
    for (const [conversation, left] of [["per-subject", 1], ["per-event", 0]] as const) {
      const one = world((node) => { node("order").conversation = conversation; }), first = one.begun();
      ask(one, first, "q", { thread: first.thread });
      one.send(order());
      expect(one.box.store.questions.withdrawn(), conversation).toEqual([]);
      one.send(order({ region: "south" }));
      expect(one.box.store.questions.withdrawn(), conversation).toHaveLength(left);
    }
  });

  it("is taken back when the key that names its subject is lost", () => {
    const one = world(), first = one.begun();
    ask(one, first);
    one.box.store.close();
    rmSync(join(one.dir, "event-channels-key"));
    one.box.store = openEventChannels(one.dir, { now: () => one.clock.now });
    one.box.store.newSecret(one.box.id, "secret");
    expect(one.box.store.questions.withdrawn()).toHaveLength(1);
  });
});

describe("what an event ignored looks like", () => {
  const ignored = (one: ReturnType<typeof world>) => one.box.store.ignored(one.box.id).map(({ why, type, events }) => ({ why, type, events }));

  it("is kept by reason and type while the channel is on or watching, and never while it is paused", () => {
    const one = world();
    one.send({ ...order(), event: "Ping" });
    one.box.store.setState(one.box.id, "watching");
    one.send(order({ region: "west" }));
    one.send(order({ region: "west", status: "lost" }));
    one.send(order({ id: 9, status: "doing" }));
    one.box.store.setState(one.box.id, "paused");
    one.send({ ...order(), event: "Ping" });
    expect(ignored(one)).toEqual([
      { why: "other-type", type: "Ping", events: 1 }, { why: "no-destination", type: "OrderChanged", events: 1 },
      { why: "unexpected", type: "OrderChanged", events: 1 }, { why: "no-case", type: "OrderChanged", events: 1 },
    ]);
    expect(JSON.stringify(one.box.store.ignored(one.box.id))).not.toContain("west");
  });

  it("leaves out what is known already: repeated, late and silenced", () => {
    const one = world();
    one.send(order({ status: "doing" }, "same"));
    one.box.store.forgetIgnored(one.box.id);
    one.send(order({ status: "doing" }, "same"));
    one.send(order({ updatedAt: "2020-01-01T00:00:00Z" }));
    one.send(order({ assigneeId: "9" }));
    one.send(order());
    expect(ignored(one)).toEqual([]);
  });

  it("is not kept without a log, nor of an event from inside", () => {
    const quiet = world(undefined, { log: false });
    quiet.send({ ...order(), event: "Ping" });
    expect(ignored(quiet)).toEqual([]);
    const one = world(), first = one.begun();
    one.emit(first.subject, "finished");
    expect(ignored(one)).toEqual([]);
  });

  it("counts a body once, however many of its items were ignored alike", () => {
    const one = world((node, flow) => {
      flow.nodes.push({ id: "each", type: "split", items: "@body.orders" });
      flow.links = flow.links.filter(([from]) => from !== "in").concat([["in", "each"], ["each", "order"]]);
      node("in").event = { ...node("in").event, id: ["order.id"], type: "@body.event" };
    });
    one.send({ event: "OrderChanged", orders: [1, 2, 3].map((id) => ({ ...order({ id, status: "doing" }) })) });
    expect(ignored(one)).toEqual([{ why: "no-case", type: "OrderChanged", events: 1 }]);
  });

  it("is kept of the items of a poll too", async () => {
    const answer = { data: [] as unknown[] }, one = pollWorld({}, () => Response.json(answer));
    const { flow, id } = one, rules = { id: "rules", type: "decide", cases: [{ port: "free", when: [{ field: "assignee", is: "filled" }] }] };
    one.store.revise(id, one.store.get(id)!.revision, { flow: { ...flow, nodes: [...flow.nodes, rules], links: [["in", "order"], ["order", "rules"], ["rules.free", "call"]] }, slots: { planner: { bots: ["a"] }, reader: { bots: ["a"] } }, log: true, by: "p" });
    await one.round();
    answer.data = [{ id: 2, status: "new", assigneeId: { segredo: 1 }, updatedAt: "2026-12-23T12:01:00Z" }];
    await one.round();
    expect(one.store.ignored(one.id)).toMatchObject([{ why: "unexpected" }]);
    expect(JSON.stringify(one.store.ignored(one.id))).toContain("assigneeId");
  });
});
