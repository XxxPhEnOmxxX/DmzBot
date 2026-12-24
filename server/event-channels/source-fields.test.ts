import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { type Delivery, readEvent } from "./source-fields.ts";

const source = (name: string, edit?: (node: any) => void): FlowNode => {
  const flow = JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
  edit?.(flow.nodes[0]);
  return flow.nodes[0]!;
};
const delivery = (body: unknown, headers: Record<string, string> = {}, item?: unknown): Delivery => ({ body, header: (name) => headers[name.toLowerCase()], ...(item === undefined ? {} : { item }) });

const order = { id: 501, status: "new", assigneeId: null, region: "North", updatedAt: "2026-12-22T09:00:00-03:00" };
const changed = { event: "OrderChanged", eventId: "e1", sentAt: "2026-12-22T12:00:01Z", order };
const noted = { event: "NoteAdded", eventId: "e2", sentAt: "2026-12-22T12:05:00Z", note: { text: "Peça chegou", createdAt: "2026-12-22T12:04:59Z", order: { id: "501", status: "doing", assigneeId: null, region: "north" } } };

describe("the named fields of an event", () => {
  it("are the same names, read where each type of event has them", () => {
    expect(readEvent(source("work-orders"), delivery(changed))).toEqual({
      is: "event", type: "OrderChanged", id: "e1", at: "2026-12-22T12:00:01.000Z",
      fields: {
        order: { is: "value", value: "501" }, status: { is: "value", value: "new" }, assignee: { is: "null" }, region: { is: "value", value: "north" },
        updated: { is: "value", value: "2026-12-22T12:00:00.000Z" }, note: { is: "not-in-type" },
      },
    });
    expect(readEvent(source("work-orders"), delivery(noted))).toMatchObject({
      type: "NoteAdded", fields: { order: { is: "value", value: "501" }, region: { is: "value", value: "north" }, note: { is: "value", value: "Peça chegou" } },
    });
  });

  it("tell a missing field from a null one, unless the flow says it may be missing", () => {
    const { assigneeId: _gone, ...rest } = order;
    const body = { ...changed, order: rest };
    expect(readEvent(source("work-orders"), delivery(body))).toMatchObject({ fields: { assignee: { is: "missing" } } });
    expect(readEvent(source("work-orders", (node) => { node.fields.assignee.optional = true; }), delivery(body))).toMatchObject({ fields: { assignee: { is: "null" } } });
  });

  it("do not take a value of another kind", () => {
    expect(readEvent(source("work-orders"), delivery({ ...changed, order: { ...order, status: "lost", id: { a: 1 }, updatedAt: "yesterday" } })))
      .toMatchObject({ fields: { status: { is: "mismatch" }, order: { is: "mismatch" }, updated: { is: "mismatch" } } });
  });

  it("read only what the body itself has", () => {
    const node = source("work-orders", (one) => { one.fields.region.path["*"] = "order.constructor.name"; one.fields.note.path["*"] = "order.toString"; });
    expect(readEvent(node, delivery(changed))).toMatchObject({ fields: { region: { is: "missing" }, note: { is: "missing" } } });
  });

  it("leave out an event of a type the flow does not take, and one with no type or id", () => {
    expect(readEvent(source("work-orders"), delivery({ ...changed, event: "Ping" }))).toEqual({ is: "other-type", type: "Ping" });
    expect(readEvent(source("work-orders"), delivery({ ...changed, event: undefined }))).toEqual({ is: "unexpected", what: "type" });
    expect(readEvent(source("work-orders"), delivery({ ...changed, eventId: null }))).toEqual({ is: "unexpected", what: "id" });
    expect(readEvent(source("work-orders"), delivery("text"))).toEqual({ is: "unexpected", what: "type" });
  });

  it("come from an item of a list, or from the whole body when the path says so", () => {
    const item = { labels: { alertname: "Disk", instance: "db1" }, status: "firing", fingerprint: "f1", startsAt: "2026-12-22T10:00:00Z" };
    expect(readEvent(source("alarms"), delivery({ groupKey: "g1", alerts: [item] }, {}, item))).toMatchObject({
      type: null, fields: { rule: { is: "value", value: "Disk" }, severity: { is: "null" }, group: { is: "value", value: "g1" } },
    });
  });

  it("come from headers too, and an id made of several parts tells its parts apart", () => {
    const read = readEvent(source("repository"), delivery({ action: "completed", repository: { full_name: "a/b" }, check_run: { conclusion: "failure", pull_requests: [{ number: 7 }] } },
      { "x-github-event": "check_run", "x-github-delivery": "d1" }));
    expect(read).toMatchObject({ type: "check_run", id: "d1", fields: { number: { is: "value", value: 7 }, result: { is: "value", value: "failure" } } });
    const id = (fingerprint: string, startsAt: string) => {
      const item = { labels: {}, status: "firing", fingerprint, startsAt };
      const one = readEvent(source("alarms"), delivery({}, {}, item));
      return one.is === "event" ? one.id : one;
    };
    expect(id("a", "b:c")).not.toEqual(id("a:b", "c"));
  });

  it("read a time sent as a number, and leave a written date alone", () => {
    const at = (path: string, read: string[]) => readEvent(source("work-orders", (node) => { node.fields.updated = { kind: "date", read, path: { "*": path } }; }), delivery({ ...changed, s: 1798070400, ms: "1798070400000", iso: "2026-12-24", bad: "x" }));
    for (const [path, read] of [["s", "epoch-seconds"], ["ms", "epoch-ms"], ["iso", "epoch-seconds"]] as const) expect(at(path, [read])).toMatchObject({ fields: { updated: { is: "value", value: "2026-12-24T00:00:00.000Z" } } });
    expect(at("bad", ["epoch-ms"])).toMatchObject({ fields: { updated: { is: "mismatch" } } });
    expect(at("s", ["trim"])).toMatchObject({ fields: { updated: { is: "mismatch" } } });
  });

  it("are null when what holds them is null", () => {
    const node = source("work-orders", (one) => { one.fields.assignee.path["*"] = "order.assigneeId.key"; });
    expect(readEvent(node, delivery(changed))).toMatchObject({ fields: { assignee: { is: "null" } } });
  });

  it("are cleaned the way the flow says before they are read, and nothing left is null", () => {
    const form = { form_id: "9", sent_at: "2026-12-22", topic: "  Sales ", phone: "+55 (11) 0000-0000", message: "Oi" };
    expect(readEvent(source("contact-form"), delivery(form))).toMatchObject({ fields: { topic: { is: "value", value: "sales" }, phone: { is: "value", value: "551100000000" } } });
    expect(readEvent(source("contact-form"), delivery({ ...form, phone: "none" }))).toMatchObject({ fields: { phone: { is: "null" } } });
  });

  it("say which ones that may be missing were not there, apart from those that came empty", () => {
    const node = source("work-orders", (one) => { one.fields.assignee.optional = true; one.fields.region.optional = true; }), { region: _gone, ...rest } = order;
    expect(readEvent(node, delivery({ ...changed, order: rest }))).toMatchObject({ absent: ["region"], fields: { assignee: { is: "null" }, region: { is: "null" } } });
  });

  it("may be the type of the event itself, whichever it is, and in none where the flow tells none apart", () => {
    const typed = (name: string, values: string[]) => source(name, (one) => { one.fields.what = { kind: "choice", values, path: { "*": "@type" } }; });
    expect(readEvent(typed("work-orders", ["OrderChanged", "NoteAdded"]), delivery(noted))).toMatchObject({ fields: { what: { is: "value", value: "NoteAdded" } } });
    expect(readEvent(typed("poll-orders", ["broke"]), delivery({ id: 1, updatedAt: "2026-12-22T10:00:00Z", status: "new" }))).toMatchObject({ fields: { what: { is: "not-in-type" } } });
  });
});
