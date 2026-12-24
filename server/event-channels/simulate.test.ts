import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelTestInput } from "../../shared/event-channel-view.ts";
import { sampleOf } from "./sample.ts";
import { checkSample, simulate } from "./simulate.ts";
import { type Edit, flowOf } from "./testing/inside-world.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const now = Date.UTC(2026, 11, 23, 12);
let id = 0;
const order = (more: object = {}) => ({ body: JSON.stringify({ event: "OrderChanged", eventId: `e${++id}`, sentAt: "2026-12-23T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z", ...more } }) });
const only = (flow: FlowDocument, request: { body: string; headers?: Record<string, string> }) => {
  const [tested] = simulate(flow, [request], { now });
  if (!tested?.read) throw new Error("not read");
  return tested.events[0]!;
};

describe("the test mode", () => {
  it("tells, node by node, where each field was, which rule held and what the bot would be told", () => {
    const event = only(load("work-orders"), order());
    expect(event.type).toBe("OrderChanged");
    expect(event.fields).toContainEqual({ name: "status", path: "order.status", reading: { is: "value", value: "new" } });
    expect(event.fields).toContainEqual({ name: "note", path: null, reading: { is: "not-in-type" } });
    const rules = event.steps.find(({ type }) => type === "decide")!;
    expect(rules.port).toBe("opened");
    expect(rules.checks!.filter(({ held }) => held)).toMatchObject([{ port: "opened", field: "status", is: "equals" }]);
    expect(event.subject).toMatchObject({ before: null, after: "open", fresh: true });
    expect(event.notice).toMatchObject({ slot: "north-team", waitMs: 4_000 });
    expect(event.notice!.bytes).toBe(Buffer.byteLength(JSON.stringify(event.notice!.fields)));
  });

  it("carries a subject from one request to the next, and forgets it after", () => {
    const flow = load("work-orders"), run = () => simulate(flow, [order(), order({ assigneeId: "9" }), order()], { now }).map((one) => (one.read ? one.events[0]!.effect.is : null));
    expect(run()).toEqual(["wake", "state", "ignored"]);
    expect(run()).toEqual(["wake", "state", "ignored"]);
  });

  it("reads the body and the headers as the address does", () => {
    const form = only(load("contact-form"), { body: "form_id=1&sent_at=2026-12-23&topic=sales&phone=&message=Oi" });
    expect(form.effect.is).toBe("wake");
    expect(only(load("repository"), { body: "{}", headers: { "X-GitHub-Event": "other", "X-GitHub-Delivery": "d1" } }).effect).toMatchObject({ is: "ignored", why: "other-type" });
    expect(simulate(load("work-orders"), [{ body: "a=1" }], { now })).toEqual([{ read: false }]);
  });

  it("shows each item of a list, and how many would be left out", () => {
    const alerts = Array.from({ length: 103 }, (_one, at) => ({ labels: { alertname: "Disk", instance: `db${at}`, severity: "critical" }, status: "firing", startsAt: "2026-12-23T10:00:00Z", fingerprint: `f${at}` }));
    const [tested] = simulate(load("alarms"), [{ body: JSON.stringify({ alerts }) }], { now });
    expect(tested).toMatchObject({ read: true, omitted: 3 });
    expect(tested!.read && tested!.events).toHaveLength(100);
  });
});

describe("an event from inside in the test mode", () => {
  const flow = (edit?: Edit) => flowOf(edit), run = (requests: ChannelTestInput[], edit?: Edit) => simulate(flow(edit), requests, { now }).map((one) => { if (!one.read) throw new Error("not read"); return one.events[0]!; });
  const over = { inside: "hand_over", fields: { team: "south", summary: "Falta a peça" } };

  it("is about the subject of the event before it, and is told as a channel would tell it", () => {
    const [, event] = run([order(), over]);
    expect(event).toMatchObject({ type: "hand_over", effect: { is: "wake", slot: "south-team" }, subject: { before: "open", after: "open", fresh: false } });
    expect(event!.fields).toContainEqual({ name: "region", path: "team", reading: { is: "value", value: "south" } });
    expect(event!.fields).toContainEqual({ name: "status", path: null, reading: { is: "not-in-type" } });
    expect(event!.notice!.fields).toEqual([{ name: "order", value: "7", kept: true }, { name: "status", value: "new", kept: true }, { name: "note", value: "Falta a peça" }]);
  });

  it("made by the server has what the subject last had, and only its own ways", () => {
    expect(run([order(), over, { inside: "broke" }])[2]).toMatchObject({ effect: { slot: "backup" }, notice: { fields: [{ name: "order", value: "7", kept: true }, { name: "status" }, { name: "assignee", value: null }] } });
    expect(run([order(), { inside: "quiet" }])[1]).toMatchObject({ effect: { is: "state", set: "closed" } });
  });

  it("gives the subject away, as in a channel, until it closes", () => {
    const [, , kept, , again] = run([order(), over, order(), order({ status: "closed" }), order()]);
    expect([kept, again]).toMatchObject([{ effect: { slot: "south-team" }, notice: { slot: "south-team" } }, { effect: { slot: "north-team" } }]);
    expect(run([order(), { inside: "hand_over", fields: { team: "north" } }, order({ region: "south" })])[2]).toMatchObject({ effect: { slot: "south-team" } });
  });

  it("gives it back once the rules point to a third destination, and takes it by the server's own too, as in a channel", () => {
    const third: Edit = (node, flow) => {
      node("rules").cases.unshift({ port: "third", when: [{ field: "assignee", is: "equals", value: "third" }] });
      flow.links.push(["rules.third", "reserve"]);
    };
    const slots = (requests: ChannelTestInput[]) => run(requests, third).map(({ effect }) => (effect.is === "wake" ? effect.slot : effect.is));
    expect(slots([order(), over, order({ region: "south" }), order(), order({ assigneeId: "third" }), order()])).toEqual(["north-team", "south-team", "south-team", "south-team", "backup", "north-team"]);
    expect(slots([order(), { inside: "broke" }, order(), order({ region: "south" }), order()])).toEqual(["north-team", "backup", "backup", "south-team", "north-team"]);
    expect(slots([order(), over, order({ region: "south" }), { inside: "hand_over", fields: { team: "north" } }, order({ region: "south" }), order({ assigneeId: "third" })])).toEqual(["north-team", "south-team", "south-team", "north-team", "north-team", "backup"]);
  });

  it("says why it is refused: by its field, or by the subject it has not", () => {
    const [first] = run([over]);
    expect(first).toEqual({ type: "hand_over", effect: { is: "ignored", why: "no-subject" }, steps: [], fields: [], subject: null, notice: null });
    expect(run([order({ status: "closed" }), over])[1]!.effect).toEqual({ is: "ignored", why: "closed" });
    expect(run([order(), { inside: "gone" }])[1]!.effect).toEqual({ is: "ignored", why: "not-declared" });
    expect(run([order(), { inside: "hand_over", fields: {} }])[1]!.effect).toEqual({ is: "unexpected", what: "team" });
  });
});

describe("a flow against what was collected", () => {
  it("shows where each field is and as what, and has no value to show", () => {
    const body = JSON.parse(order({ note: "palavra-sintetica" }).body) as object, checked = checkSample(load("work-orders"), "OrderChanged", sampleOf(body));
    expect(checked).toContainEqual({ name: "status", path: "order.status", types: ["text"], present: 1, of: 1 });
    expect(checked).toContainEqual({ name: "note", path: null, types: null, present: 0, of: 0 });
    expect(JSON.stringify(checked)).not.toMatch(/palavra|north/);
    expect(checkSample(load("work-orders"), "OrderChanged", sampleOf({}))).toContainEqual({ name: "status", path: "order.status", types: null, present: 0, of: 1 });
  });

  it("finds the type of the event in every one that has a type", () => {
    expect(checkSample(flowOf(), "OrderChanged", sampleOf({}))).toContainEqual({ name: "what", path: "@type", types: ["text"], present: 1, of: 1 });
  });

  it("looks in the items of a list the flow splits", () => {
    const flow = load("alarms"), sample = sampleOf({ alerts: [{ status: "firing" }, {}] });
    const status = Object.entries(flow.nodes[0]!.fields as Record<string, { path: Record<string, string> }>).find(([, field]) => field.path["*"] === "status")![0];
    expect(checkSample(flow, null, sample)).toContainEqual({ name: status, path: "status", types: ["text"], present: 1, of: 2 });
  });
});
