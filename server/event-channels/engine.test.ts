import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { decide, decideInside, type InsideEvent, type Outcome, type SubjectState } from "./engine.ts";
import type { FieldReading } from "./source-fields.ts";

const NOW = Date.UTC(2026, 11, 22, 12);
const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
type Edit = (node: (id: string) => FlowNode & Record<string, any>, flow: FlowDocument) => void;

/** A channel that keeps its subjects between events, as the store does. */
function channel(name: string, edit?: Edit) {
  const flow = load(name), subjects = new Map<string, SubjectState>();
  edit?.((id) => flow.nodes.find((node) => node.id === id)!, flow);
  const all = (body: unknown, headers: Record<string, string> = {}) => {
    const result = decide(flow, { body, header: (key) => headers[key] }, { now: NOW, subject: (key) => subjects.get(key) ?? null });
    for (const { subject } of result.outcomes) if (subject) subjects.set(subject.key, subject.after);
    return result;
  };
  return { all, subjects, one: (body: unknown, headers?: Record<string, string>): Outcome => { const { outcomes } = all(body, headers); expect(outcomes).toHaveLength(1); return outcomes[0]!; } };
}

let tick = 0;
const order = (more: object = {}, type = "OrderChanged") => ({
  event: type, eventId: `e${++tick}`, sentAt: "2026-12-22T12:00:00Z",
  order: { id: 7, status: "doing", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z", ...more },
});
const note = (text: string, more: object = {}) => ({
  event: "NoteAdded", eventId: `e${++tick}`, sentAt: "2026-12-22T12:00:00Z",
  note: { text, createdAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "doing", assigneeId: null, region: "north", ...more } },
});

describe("what an event does", () => {
  it("wakes the slot of its value, after the wait, with only the fields listed", () => {
    expect(channel("work-orders").one(order({ status: "new" })).effect).toEqual({ is: "wake", node: "call", slot: "north-team", waitMs: 4_000, fields: ["order", "status", "note"] });
    expect(channel("work-orders").one(order({ status: "new", region: "SOUTH" })).effect).toMatchObject({ is: "wake", slot: "south-team" });
  });

  it("changes the subject and wakes nobody", () => {
    const orders = channel("work-orders");
    expect(orders.one(order({ assigneeId: "9" }))).toMatchObject({ effect: { is: "state", node: "mute", set: "silenced" }, subject: { before: null, after: { status: "silenced" }, fresh: true } });
    expect(orders.one(order({ status: "closed" }))).toMatchObject({ effect: { is: "state", set: "closed" }, subject: { before: { status: "silenced" }, after: { status: "closed" }, fresh: false } });
  });

  it("is ignored, with the reason", () => {
    expect(channel("work-orders").one(order()).effect).toEqual({ is: "ignored", why: "no-case", node: "rules" });
    expect(channel("work-orders").one(order({}, "Ping")).effect).toEqual({ is: "ignored", why: "other-type" });
    expect(channel("work-orders").one(order({ status: "new", region: "west" })).effect).toEqual({ is: "ignored", why: "no-destination", node: "call" });
    expect(channel("stock").one({ reading: { id: 1, sku: "a", left: 5, counted: false } }).effect).toEqual({ is: "ignored", why: "no-link", node: "rules" });
  });

  it("follows the first case that holds, not the last", () => {
    expect(channel("work-orders").one(order({ status: "closed", assigneeId: "9" })).effect).toMatchObject({ set: "closed" });
    const swapped = channel("work-orders", (node) => { node("rules").cases.reverse(); });
    expect(swapped.one(order({ status: "closed", assigneeId: "9" })).effect).toMatchObject({ set: "silenced" });
  });

  it("tells its way, for the test mode", () => {
    expect(channel("work-orders").one(order({ status: "new" })).steps).toEqual([
      { node: "in", type: "source" }, { node: "order", type: "subject" },
      { node: "rules", type: "decide", port: "opened", checks: [
        { port: "done", field: "status", is: "in", held: false }, { port: "taken", field: "assignee", is: "filled", held: false }, { port: "opened", field: "status", is: "equals", held: true }] },
      { node: "gather", type: "wait" }, { node: "call", type: "wake" },
    ]);
  });
});

describe("a field that is null, missing or of another kind", () => {
  const rule = (is: string, more: object = {}, field = "assignee") => channel("work-orders", (node) => { node("rules").cases = [{ port: "done", when: [{ field, is, ...more }] }]; });
  const { assigneeId: _gone, ...without } = order().order;
  const held = (outcome: Outcome) => outcome.effect.is === "state";

  it("is null to a rule only when it came null", () => {
    expect(held(rule("null").one(order()))).toBe(true);
    expect(held(rule("not-equals", { value: "9" }).one(order()))).toBe(true);
    expect(held(rule("filled").one(order()))).toBe(false);
    expect(rule("null").one({ ...order(), order: without }).effect).toEqual({ is: "unexpected", what: "assignee", node: "rules" });
  });

  it("may be missing only for absent", () => {
    expect(held(rule("absent").one({ ...order(), order: without }))).toBe(true);
    expect(held(rule("absent").one(order()))).toBe(false);
  });

  it("holds no rule at all when the event's type has no such field", () => {
    for (const [is, more] of [["null", {}], ["absent", {}], ["filled", {}]] as const) expect(rule(is, more, "note").one(order()).effect).toMatchObject({ is: "ignored", why: "no-case" });
  });

  it("makes the event unexpected as a key, a rule or a destination, and changes nothing", () => {
    const orders = channel("work-orders");
    expect(orders.one(order({ id: null }))).toMatchObject({ effect: { is: "unexpected", what: "order", node: "order" }, subject: null });
    expect(orders.one(order({ status: "lost" }))).toMatchObject({ effect: { is: "unexpected", what: "status", node: "rules" }, subject: null });
    expect(orders.one(order({ status: "new", region: { a: 1 } }))).toMatchObject({ effect: { is: "unexpected", what: "region", node: "call" }, subject: null });
    expect(orders.one({ ...order(), eventId: null })).toMatchObject({ event: null, effect: { is: "unexpected", what: "id" } });
    expect(orders.subjects.size).toBe(0);
  });
});

describe("a subject", () => {
  it("remembers what it kept: changed is false the first time and true when the value moves", () => {
    const orders = channel("work-orders");
    expect(orders.one(order()).effect).toMatchObject({ why: "no-case" });
    expect(orders.one(order()).effect).toMatchObject({ why: "no-case" });
    expect(orders.one(note("oi", { status: "new" })).effect).toMatchObject({ is: "wake" });
    expect(orders.one(order()).effect).toMatchObject({ is: "wake" });
  });

  it("keeps the last value when an event does not have the field", () => {
    const orders = channel("work-orders", (node) => { node("in").fields.status.path = { OrderChanged: "order.status" }; node("rules").cases = [{ port: "news", when: [{ field: "status", is: "changed" }] }]; });
    orders.one(order());
    orders.one(note("oi"));
    expect(orders.one(order()).effect).toMatchObject({ why: "no-case" });
    expect(orders.one(order({ status: "new" })).effect).toMatchObject({ is: "wake" });
  });

  it("is not moved by an event older than the last, nor stopped by one as old", () => {
    const orders = channel("work-orders");
    orders.one(order({ status: "closed" }));
    const late = orders.one(order({ status: "new", updatedAt: "2026-12-22T08:59:59-03:00" }));
    expect(late).toMatchObject({ effect: { is: "ignored", why: "late", node: "order" }, subject: null });
    expect(orders.one(order({ status: "new" }))).toMatchObject({ effect: { is: "wake" }, subject: { before: { status: "closed" }, after: { status: "open" }, fresh: true } });
  });

  it("is unexpected when its order is not there to read", () => {
    expect(channel("work-orders").one(order({ updatedAt: "soon" })).effect).toEqual({ is: "unexpected", what: "updated", node: "order" });
  });

  it("wakes nobody while silenced, still remembers, and only open ends it", () => {
    const orders = channel("work-orders", (node, flow) => {
      node("rules").cases.unshift({ port: "back", when: [{ field: "note", is: "equals", value: "voltar" }] });
      flow.nodes.push({ id: "again", type: "state", set: "open" });
      flow.links.push(["rules.back", "again"]);
    });
    orders.one(order({ assigneeId: "9" }));
    expect(orders.one(note("oi"))).toMatchObject({ effect: { is: "ignored", why: "silenced", node: "call" }, subject: { after: { status: "silenced" } } });
    expect(orders.one(note("voltar"))).toMatchObject({ effect: { is: "state", set: "open" }, subject: { after: { status: "open" } } });
    expect(orders.one(note("oi")).effect).toMatchObject({ is: "wake" });
  });

  it("is told apart by its whole key", () => {
    const alarms = channel("alarms"), item = (alertname: string, instance: string) => ({ labels: { alertname, instance, severity: "critical" }, status: "firing", fingerprint: `${alertname}${instance}`, startsAt: "2026-12-22T10:00:00Z" });
    alarms.all({ alerts: [item("a", "b:c"), item("a:b", "c")] });
    expect(alarms.subjects.size).toBe(2);
  });
});

describe("the memory of a subject", () => {
  it("holds what is kept and nothing of the words someone wrote", () => {
    const orders = channel("work-orders");
    expect(orders.one(note("palavras de alguém")).subject!.after.memory).toEqual({ changed: { status: "doing" } });
    expect(JSON.stringify([...orders.subjects])).not.toContain("palavras");
  });

  it("fits twenty long values, and stays as it was when an entry would pass its limit", () => {
    const wide = (size: number) => channel("work-orders", (node) => {
      const names = Array.from({ length: 20 }, (_one, at) => `wide${at}`), value = "x".repeat(size);
      for (const name of names) node("in").fields[name] = { kind: "choice", values: [value, "short"], path: { "*": "order.wide" } };
      node("order").keep = names;
      node("rules").cases = [{ port: "news", when: [{ field: "wide0", is: "changed" }] }];
    });
    expect(wide(200).one(order({ wide: "x".repeat(200) })).subject!.after.memory.changed).toHaveProperty("wide19");
    const over = wide(500);
    over.one(order({ wide: "short" }));
    expect(over.one(order({ wide: "x".repeat(500) })).subject!.after.memory.changed).toMatchObject({ wide0: "short" });
  });
});

describe("a rule on a limit", () => {
  const below = (value: unknown, left: unknown) => channel("stock", (node) => { node("rules").cases = [{ port: "low", when: [{ field: "left", is: "below", value }] }]; }).one({ reading: { id: 1, sku: "a", left, counted: true } }).effect;
  const above = (value: string, expires: unknown) => channel("stock", (node) => { node("rules").cases = [{ port: "low", when: [{ field: "expires", is: "above", value }] }]; }).one({ reading: { id: 1, sku: "a", left: 1, counted: true, expires } }).effect;

  it("is strict, for numbers sent as numbers or as text", () => {
    expect(below(10, 9.99)).toMatchObject({ is: "wake" });
    expect(below(10, "9")).toMatchObject({ is: "wake" });
    expect(below(10, 10)).toMatchObject({ why: "no-case" });
    expect(below(10, null)).toMatchObject({ why: "no-case" });
    expect(below(10, "nine")).toMatchObject({ is: "unexpected", what: "left" });
  });

  it("compares dates as instants", () => {
    expect(above("2026-12-22T12:00:00Z", "2026-12-22T09:00:01-03:00")).toMatchObject({ is: "wake" });
    expect(above("2026-12-22T12:00:00Z", "2026-12-22T09:00:00-03:00")).toMatchObject({ why: "no-case" });
    expect(above("2026-12-22", "2026-12-22T00:00:00")).toMatchObject({ why: "no-case" });
  });
});

describe("the flows kept from format 1", () => {
  it("alarms: each item of the list is its own event, and one body may move a subject twice", () => {
    const item = (status: string, severity?: string, name = "Disk") => ({ labels: { alertname: name, instance: "db1", ...(severity ? { severity } : {}) }, status, fingerprint: `${name}${status}`, startsAt: "2026-12-22T10:00:00Z" });
    const { outcomes, omitted } = channel("alarms").all({ groupKey: "g", alerts: [item("firing", "critical"), item("resolved"), item("firing", "warning", "Cpu")] });
    expect(outcomes.map(({ effect }) => effect)).toEqual([
      { is: "wake", node: "call", slot: "on-call", waitMs: 0, fields: ["rule", "place", "severity"] }, { is: "state", node: "close", set: "closed" }, { is: "ignored", why: "no-case", node: "rules" }]);
    expect(outcomes[1]!.subject!.before).toEqual(outcomes[0]!.subject!.after);
    expect(omitted).toBe(0);
  });

  it("alarms: takes a hundred items, counts the rest, and says when there is no list", () => {
    const item = (at: number) => ({ labels: { alertname: "Disk", instance: `db${at}` }, status: "resolved", fingerprint: `f${at}`, startsAt: "2026-12-22T10:00:00Z" });
    const many = channel("alarms").all({ alerts: Array.from({ length: 103 }, (_one, at) => item(at)) });
    expect([many.outcomes.length, many.omitted]).toEqual([100, 3]);
    expect(channel("alarms").one({ alerts: [] }).effect).toEqual({ is: "ignored", why: "no-items", node: "each" });
    expect(channel("alarms").one({ alerts: "x" }).effect).toEqual({ is: "unexpected", what: "items", node: "each" });
  });

  it("repository: one subject from a number each type of event has elsewhere", () => {
    const hub = channel("repository"), repository = { full_name: "a/b" };
    const failed = hub.one({ action: "completed", repository, check_run: { conclusion: "failure", pull_requests: [{ number: 7 }] } }, { "x-github-event": "check_run", "x-github-delivery": "d1" });
    const closed = hub.one({ action: "closed", repository, pull_request: { number: 7 } }, { "x-github-event": "pull_request", "x-github-delivery": "d2" });
    expect([failed.effect, closed.effect]).toMatchObject([{ is: "wake", slot: "reviewer" }, { is: "state", set: "closed" }]);
    expect(closed.subject!.key).toBe(failed.subject!.key);
  });

  it("contact form: with no subject, each event stands alone", () => {
    const form = channel("contact-form"), body = { form_id: "1", sent_at: "2026-12-22", topic: " Sales", phone: "", message: "Oi" };
    expect(form.one(body)).toMatchObject({ subject: null, effect: { is: "wake", slot: "sales", waitMs: 0 } });
    expect(form.one({ ...body, topic: "other" }).effect).toMatchObject({ is: "unexpected", what: "topic" });
  });

  it("stock: wakes when it falls under the limit, once while it stays the same", () => {
    const stock = channel("stock"), read = (left: number, more: object = {}) => stock.one({ reading: { id: ++tick, sku: "a", left, counted: true, ...more } }).effect;
    expect(read(20)).toMatchObject({ why: "no-case" });
    expect(read(9)).toMatchObject({ is: "wake", waitMs: 60_000 });
    expect(read(9)).toMatchObject({ why: "no-case" });
    expect(read(51)).toMatchObject({ is: "state", set: "open" });
    expect(read(20, { expires: "2027-01-30" })).toMatchObject({ is: "wake" });
  });

  it("orders by polling: an item is an event like any other", () => {
    expect(channel("poll-orders").one({ id: 1, updatedAt: "2026-12-22T10:00:00Z", status: "new" })).toMatchObject({ effect: { is: "wake", slot: "planner" }, event: { at: "2026-12-22T10:00:00.000Z" } });
  });
});

describe("the last value of each field a subject keeps", () => {
  const last = (outcome: Outcome) => outcome.subject!.after.last;
  const taking = (edit?: Edit): Edit => (node, flow) => { node("in").internal = { broke: { kind: "failed" } }; edit?.(node, flow); };

  it("is what the newest event with that field brought, and null once it came empty", () => {
    const orders = channel("work-orders", taking((node) => { node("in").fields.region = { kind: "id", optional: true, path: { OrderChanged: "order.region" } }; }));
    expect(last(orders.one(order({ assigneeId: null })))).toEqual({ order: "7", status: "doing", assignee: null, region: "north", updated: "2026-12-22T12:00:00.000Z" });
    expect(last(orders.one(note("oi", { status: "new" })))).toMatchObject({ status: "new", region: "north" });
    const { region: _gone, ...rest } = order().order;
    expect(last(orders.one({ ...order(), order: rest }))).toMatchObject({ region: "north" });
    expect(last(orders.one(order({ region: "" })))).toMatchObject({ region: null });
  });

  it("is never text, personal, what looks like someone's contact, or the type of the event", () => {
    const orders = channel("work-orders", taking((node) => {
      node("in").fields.region.personal = true;
      node("in").fields.what = { kind: "choice", values: ["OrderChanged", "NoteAdded"], path: { "*": "@type" } };
    }));
    expect(Object.keys(last(orders.one(note("palavras", { assigneeId: "5511900000000" })))!).sort()).toEqual(["order", "status", "updated"]);
  });

  it("is gone once the subject closes, and one that opens again starts with none", () => {
    const orders = channel("work-orders", taking((node) => { node("in").fields.region.optional = true; }));
    orders.one(order());
    expect(last(orders.one(order({ status: "closed" })))).toBeUndefined();
    const [[key, state]] = [...orders.subjects] as [[string, SubjectState]], { region: _gone, ...rest } = order().order;
    orders.subjects.set(key, { ...state, last: { region: "north" } });
    expect(Object.keys(last(orders.one({ ...order(), order: { ...rest, assigneeId: "9" } }))!)).not.toContain("region");
  });

  it("is kept only by a flow that takes events from inside, which are all it is for", () => {
    expect(last(channel("work-orders").one(order()))).toBeUndefined();
  });
});

it("tells the type of an event it does not take apart from the event, which it does not hand on", () => {
  expect(channel("work-orders").one(order({}, "Ping"))).toMatchObject({ event: null, foreign: "Ping" });
});

describe("an event from inside", () => {
  const typed: Edit = (node, flow) => {
    node("in").internal = { hand_over: { kind: "bot" }, broke: { kind: "failed" } };
    node("in").fields.what = { kind: "choice", values: ["OrderChanged", "NoteAdded", "hand_over", "broke"], path: { "*": "@type" } };
    node("rules").cases.unshift({ port: "failed", when: [{ field: "what", is: "equals", value: "broke" }] }, { port: "over", when: [{ field: "what", is: "equals", value: "hand_over" }] });
    flow.links.push(["rules.over", "gather"], ["rules.failed", "gather"]);
  };
  const open = (more: Partial<SubjectState> = {}): SubjectState => ({ status: "open", order: "2026-12-22T12:00:00.000Z", memory: { changed: { status: "doing" } }, last: { order: "7", status: "doing" }, ...more });
  const run = (type: string, fields: InsideEvent["fields"], { edit, state = open(), server = false }: { edit?: Edit; state?: SubjectState; server?: boolean } = {}) => {
    const flow = load("work-orders"), node = (id: string) => flow.nodes.find((one) => one.id === id)!;
    typed(node, flow);
    edit?.(node, flow);
    const names = Object.keys(node("in").fields as object), all = Object.fromEntries(names.map((name): [string, FieldReading] => [name, fields[name] ?? { is: "not-in-type" }]));
    return decideInside(flow, { type, id: "i1", at: null, fields: { ...all, what: { is: "value", value: type } }, server }, { node: "order", key: "k", state }, NOW);
  };
  const north: InsideEvent["fields"] = { region: { is: "value", value: "north" } };

  it("enters after the subject, with no key and no order of its own, and leaves what rules compare as it was", () => {
    const outcome = run("hand_over", { region: { is: "value", value: "south" }, status: { is: "value", value: "new" } });
    expect(outcome.effect).toMatchObject({ is: "wake", slot: "south-team", waitMs: 4_000 });
    expect(outcome.subject).toEqual({ node: "order", key: "k", before: open(), after: open({ last: { order: "7", status: "new", region: "south" } }), fresh: false });
    expect(outcome.steps.map(({ node }) => node)).toEqual(["order", "rules", "gather", "call"]);
  });

  it("wakes nobody while the subject is silenced", () => {
    expect(run("hand_over", north, { state: open({ status: "silenced" }) }).effect).toMatchObject({ is: "ignored", why: "silenced" });
  });

  it("made by the server goes only by a way that names it", () => {
    expect(run("broke", north, { server: true }).effect).toMatchObject({ is: "wake", slot: "north-team" });
    const common: Edit = (node) => { node("rules").cases = [{ port: "opened", when: [{ field: "status", is: "equals", value: "doing" }] }]; };
    const doing: InsideEvent["fields"] = { ...north, status: { is: "value", value: "doing" } };
    expect(run("hand_over", doing, { edit: common }).effect).toMatchObject({ is: "wake" });
    expect(run("broke", doing, { edit: common, server: true }).effect).toMatchObject({ is: "ignored", why: "no-case" });
    const none: Edit = (_node, flow) => { flow.links = flow.links.filter(([from]) => from !== "order").concat([["order", "gather"]]); };
    expect(run("broke", north, { edit: none, server: true }).effect).toMatchObject({ is: "ignored", why: "no-case" });
  });
});
