import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { pollBasis } from "./poll-diff.ts";
import { approvalCases, type ChannelRevision } from "./diff.ts";
import { validateFlow } from "./format.ts";
import type { EventView } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { insidePath, readValue, typeReading } from "./registry/reading.ts";
import { botSignals, MAX_SIGNAL_NOTICE_BYTES, serverSignal, signalNotice } from "./signals.ts";

type Node = FlowNode & Record<string, any>;
const INSIDE = { hand_over: { kind: "bot" }, finished: { kind: "bot" }, broke: { kind: "failed" }, quiet: { kind: "unanswered", afterMinutes: 60 } };

/** Work orders whose bot may hand the order over, with a note, or say it finished. */
const flow = (edit?: (node: (id: string) => Node, one: FlowDocument) => void): FlowDocument => {
  const one = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
  const node = (id: string) => one.nodes.find((each) => each.id === id) as Node;
  node("in").internal = structuredClone(INSIDE);
  node("in").fields.region.path.hand_over = "region";
  node("in").fields.note.path.hand_over = "summary";
  edit?.(node, one);
  return one;
};
const problems = (edit: Parameters<typeof flow>[0]) => { const check = validateFlow(flow(edit)); return check.ok ? [] : check.problems.map(({ code, node, option, name }) => ({ code, node, option, name })); };

describe("the events a channel gets from inside", () => {
  it("are declared at the source, beside those from outside", () => {
    expect(validateFlow(flow())).toMatchObject({ ok: true });
  });

  it("are told to a bot by the names it sends, and only those a bot returns", () => {
    expect(botSignals(flow())).toEqual([
      { type: "hand_over", fields: [{ at: "region", field: "region", kind: "id", optional: false }, { at: "summary", field: "note", kind: "text", optional: false, max: 500 }] },
      { type: "finished", fields: [] },
    ]);
    const picked = flow((node) => { node("in").fields.status.path.finished = "result"; });
    expect(botSignals(picked)[1]).toEqual({ type: "finished", fields: [{ at: "result", field: "status", kind: "choice", optional: false, values: ["new", "doing", "closed", "canceled"] }] });
    expect(botSignals(flow((node) => { delete node("in").internal; delete node("in").fields.region.path.hand_over; delete node("in").fields.note.path.hand_over; }))).toEqual([]);
  });

  it("are found by what the server makes them of", () => {
    expect(serverSignal(flow(), "failed")).toEqual({ type: "broke", options: { kind: "failed" } });
    expect(serverSignal(flow(), "unanswered")).toEqual({ type: "quiet", options: { kind: "unanswered", afterMinutes: 60 } });
    expect(serverSignal(flow((node) => { delete node("in").internal.broke; }), "failed")).toBeNull();
  });

  it("never have a field that only the rest of the outside types have", () => {
    const path = { "*": "order.id", hand_over: "order" };
    expect([insidePath(path, "hand_over"), insidePath(path, "finished"), insidePath({ "*": "@type" }, "finished")]).toEqual(["order", undefined, "@type"]);
  });

  it.each([
    ["a name an outside type has", (node) => { node("in").event.types.push("finished"); }, "type-taken", "internal", "finished"],
    ["two of what the server makes only once", (node) => { node("in").internal.again = { kind: "failed" }; }, "signal-repeated", "internal", "again"],
    ["no time to wait for an answer", (node) => { delete node("in").internal.quiet.afterMinutes; }, "shape", "internal.quiet.afterMinutes", undefined],
    ["too short a time", (node) => { node("in").internal.quiet.afterMinutes = 4; }, "shape", "internal.quiet.afterMinutes", undefined],
    ["more than seven days", (node) => { node("in").internal.quiet.afterMinutes = 10_081; }, "shape", "internal.quiet.afterMinutes", undefined],
    ["a source nobody registered", (node) => { node("in").internal.odd = { kind: "elsewhere" }; }, "unknown-entry", "internal.odd.kind", "elsewhere"],
    ["a place inside another", (node) => { node("in").fields.region.path.hand_over = "order.region"; }, "field-not-allowed", "fields.region.path", "region"],
    ["a place in an event the server makes", (node) => { node("in").fields.region.path.broke = "region"; }, "field-not-allowed", "fields.region.path", "region"],
    ["two fields at one place", (node) => { node("in").fields.region.path.hand_over = "summary"; }, "field-not-allowed", "fields.note.path", "note"],
    ["two texts in one type", (node) => { node("in").fields.more = { kind: "text", path: { hand_over: "more" } }; }, "field-not-allowed", "fields.more.path", "more"],
  ] as [string, NonNullable<Parameters<typeof flow>[0]>, string, string, string | undefined][])("refuse %s", (_what, edit, code, option, name) => {
    expect(problems(edit)).toContainEqual({ code, node: "in", option, name });
  });

  it("are at most ten, told in at most 2,000 bytes", () => {
    const many = (count: number) => (node: (id: string) => Node) => { for (let at = 0; at < count; at++) node("in").internal[`more-${at}`] = { kind: "bot" }; };
    expect(problems(many(6))).toEqual([]);
    expect(problems(many(7))).toEqual([expect.objectContaining({ code: "shape", option: "internal" })]);
    const values = (count: number) => Array.from({ length: count }, (_, at) => `team-of-the-${String(at).padStart(3, "0")}-${"x".repeat(20)}`);
    const wide = (count: number) => (node: (id: string) => Node) => { node("in").fields.team = { kind: "choice", values: values(count), path: { hand_over: "team" }, optional: true }; };
    let most = 0;
    while (Buffer.byteLength(signalNotice(botSignals(flow(wide(most + 1))))) <= MAX_SIGNAL_NOTICE_BYTES) most++;
    expect(problems(wide(most)).filter(({ code }) => code === "signals-too-long")).toEqual([]);
    expect(problems(wide(most + 1))).toContainEqual({ code: "signals-too-long", node: "in", option: "internal", name: undefined });
  });

  it("need a subject in the flow", () => {
    const form = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/contact-form.json", import.meta.url), "utf8")) as FlowDocument;
    const source = form.nodes.find(({ type }) => type === "source")!;
    source.internal = { finished: { kind: "bot" } };
    expect(validateFlow(form)).toMatchObject({ ok: false, problems: [{ code: "needs-subject", node: source.id, option: "internal" }] });
  });
});

describe("a field that is the type of the event", () => {
  const NAMES = ["OrderChanged", "NoteAdded", ...Object.keys(INSIDE)];
  const typed = (values: readonly string[], kind = "choice") => (node: (id: string) => Node) => { node("in").fields.what = { kind, ...(kind === "choice" ? { values } : {}), path: { "*": "@type" } }; };

  it("lists every type it can be, and no other", () => {
    expect(problems(typed(NAMES))).toEqual([]);
    expect(problems(typed(NAMES.slice(1)))).toEqual([{ code: "key-not-in-type", node: "in", option: "fields.what", name: "OrderChanged" }]);
    expect(problems(typed([...NAMES, "Other"]))).toEqual([{ code: "unknown-event-type", node: "in", option: "fields.what", name: "Other" }]);
    expect(problems(typed([], "id"))).toEqual([{ code: "field-not-allowed", node: "in", option: "fields.what", name: "what" }]);
  });

  it("is in no event of a system that tells none apart", () => {
    const field = { kind: "choice", values: ["broke"], path: { "*": "@type" } };
    expect([typeReading(channelLists, field, null), typeReading(channelLists, field, "broke")]).toEqual([{ is: "not-in-type" }, { is: "value", value: "broke" }]);
  });

  it("is so for every type at once, and is never asked of a bot", () => {
    expect(problems((node) => { typed(NAMES)(node); node("in").fields.what.path = { hand_over: "@type" }; })).toEqual([{ code: "field-not-allowed", node: "in", option: "fields.what.path", name: "what" }]);
    expect(problems((node) => { typed(NAMES)(node); node("in").fields.what.path = { "*": "@type", hand_over: "what" }; })).toEqual([{ code: "field-not-allowed", node: "in", option: "fields.what.path", name: "what" }]);
    expect(botSignals(flow(typed(NAMES)))).toEqual(botSignals(flow()));
  });

  it("is no place for anything else", () => {
    expect(problems((node) => { node("in").event.id = ["@type"]; })).toContainEqual(expect.objectContaining({ code: "shape", option: "event.id.0" }));
  });
});

describe("what a person confirms of them", () => {
  const lines = (edit: Parameters<typeof flow>[0]) => {
    const revision = (one: FlowDocument): ChannelRevision => ({ flow: one, connected: true, log: true, slots: {} });
    return approvalCases(revision(flow()), { to: revision(flow(edit)) });
  };

  it("is one that no longer comes where it may close or silence, and a higher limit", () => {
    expect(lines((node) => { delete node("in").internal.finished; })).toEqual([{ case: "loosen", node: "in", option: "internal", name: "finished" }]);
    expect(lines((node) => { node("order").internalPerDay = 11; })).toEqual([{ case: "loosen", node: "order", option: "internalPerDay" }]);
  });

  it("is one more that a bot may return, and less time to answer or the first there is", () => {
    const from = (name: string) => [{ case: "loosen", node: "in", option: "internal", name }];
    expect(lines((node) => { node("in").internal.more = { kind: "bot" }; })).toEqual(from("more"));
    expect(lines((node) => { node("in").internal.quiet.afterMinutes = 30; })).toEqual(from("quiet"));
    const without = flow((node) => { delete node("in").internal.quiet; }), revision = (one: FlowDocument): ChannelRevision => ({ flow: one, connected: true, log: true, slots: {} });
    expect(approvalCases(revision(without), { to: revision(flow()) })).toEqual(from("quiet"));
  });

  it("is a field more that a bot may give with a type already approved, by where it is read", () => {
    const from = (name: string, one = "loosen") => ({ case: one, node: "in", option: "fields", name });
    expect(lines((node) => { node("in").fields.status.path.finished = "status"; })).toEqual([from("status")]);
    expect(lines((node) => { node("in").fields.region.path.finished = "region"; })).toEqual([from("region")]);
    expect(lines((node) => { node("in").fields.note.path.finished = "summary"; })).toEqual([from("note"), from("note", "personal")]);
    expect(lines((node) => { node("in").fields.more = { kind: "id", path: { finished: "more" } }; })).toEqual([from("more")]);
  });

  it("is one it gave that closed a subject or chose where it goes, once it is gone or has another name", () => {
    const revision = (one: FlowDocument): ChannelRevision => ({ flow: one, connected: true, log: true, slots: {} });
    const old = flow((node) => { node("in").fields.status.path.finished = "status"; });
    for (const at of [undefined, "state"]) {
      const now = structuredClone(old), path = (now.nodes.find(({ id }) => id === "in") as Node).fields.status.path;
      if (at) path.finished = at; else delete path.finished;
      expect(approvalCases(revision(old), { to: revision(now) })).toEqual([{ case: "loosen", node: "in", option: "fields", name: "status" }]);
    }
    expect(lines((node) => { node("in").fields.region.path.hand_over = "area"; })).toEqual([{ case: "destination", node: "in", option: "fields", name: "region" }]);
  });

  it("is not a lower limit, more time to answer or a failure told", () => {
    expect(lines((node) => { node("order").internalPerDay = 9; node("in").internal.quiet.afterMinutes = 90; })).toEqual([]);
    const without = flow((node) => { delete node("in").internal.broke; }), revision = (one: FlowDocument): ChannelRevision => ({ flow: one, connected: true, log: true, slots: {} });
    expect(approvalCases(revision(without), { to: revision(flow()) })).toEqual([]);
  });
});

describe("a rule of its own for what the server makes", () => {
  const NAMES = ["OrderChanged", "NoteAdded", ...Object.keys(INSIDE)];
  const run = (type: string, own: boolean, cases: unknown[]) => {
    const one = flow((node) => { node("in").fields.what = { kind: "choice", values: NAMES, path: { "*": "@type" } }; node("rules").cases = cases; }), graph = graphOf(one, channelLists);
    const view: EventView = {
      lists: channelLists, now: 0, field: (name) => graph.fields[name]!, memory: () => ({ before: undefined, after: undefined }), ...(own ? { own: type } : {}),
      reading: (name) => (name === "what" ? readValue(channelLists, graph.fields.what!, type) : { is: "value", value: "new" }),
    };
    const { node, entry } = graph.nodes.get("rules")!, { checks: _checks, ...move } = entry.run!(node, view);
    return move;
  };
  const common = { port: "fresh", when: [{ field: "status", is: "equals", value: "new" }] };
  const its = { port: "broken", when: [{ field: "what", is: "in", value: ["broke", "quiet"] }] };
  const others = { port: "rest", when: [{ field: "what", is: "not-equals", value: "quiet" }] };

  it("passes over the ways out that do not name it, where one does", () => {
    expect(run("broke", true, [common, others, its])).toEqual({ move: "go", port: "broken", names: true });
    expect(run("broke", false, [common, others, its])).toEqual({ move: "go", port: "fresh" });
  });

  it("goes on by the common ones where none does, and says so", () => {
    expect(run("broke", true, [common, others])).toEqual({ move: "go", port: "fresh" });
    expect(run("broke", true, [{ port: "late", when: [{ field: "what", is: "equals", value: "quiet" }] }, common])).toEqual({ move: "go", port: "fresh" });
  });
});

it("change nothing of what a polled list is compared by", () => {
  const load = () => JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
  const old = load(), now = load(), source = now.nodes.find(({ type }) => type === "source") as Node;
  source.internal = { finished: { kind: "bot" } };
  for (const name of source.poll.compare) source.fields[name].path.finished = name;
  expect(validateFlow(now)).toMatchObject({ ok: true });
  expect(pollBasis(now)).toBe(pollBasis(old));
});
