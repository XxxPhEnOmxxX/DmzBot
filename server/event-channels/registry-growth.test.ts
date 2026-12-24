import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { channelCatalog } from "./catalog.ts";
import { approvalCases, type ChannelRevision } from "./diff.ts";
import { decide, type SubjectState } from "./engine.ts";
import { validateFlow } from "./format.ts";
import type { ChannelLists, NodeEntry, OperatorEntry, SignalEntry } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";
import { fieldName } from "./registry/schema.ts";
import { serverSignal } from "./signals.ts";
import { simulate } from "./simulate.ts";
import { accepted, offered } from "./testing/next-steps.ts";

/** Holds from the Nth event of the subject on. It remembers a count, up to the most any rule asks for. */
const seen: OperatorEntry = {
  name: "seen", since: "0.2.0", kinds: null, options: () => ({ times: z.number().int().min(1).max(100) }), form: [{ name: "times", control: "number" }],
  guide: { line: "From the Nth event of the subject on.", detail: "Only for the test that grows the registries." }, examples: { valid: { times: 2 }, invalid: { times: 0 } },
  approval: { times: "guard" },
  memory: { update: (before, { uses }) => Math.min(((before as number | undefined) ?? 0) + 1, Math.max(...uses.map((use) => use.times as number))) },
  test: ({ options, memory }) => (memory.after as number) >= (options.times as number),
};

/** Sends an event out by whether a field has a value. */
const gate: NodeEntry = {
  name: "gate", since: "0.2.0", icon: "signpost", options: () => ({ field: fieldName, strict: z.boolean().optional() }), form: [{ name: "field", control: "field" }, { name: "strict", control: "switch", optional: true }],
  guide: { line: "Two ways out by one field.", detail: "Only for the test that grows the registries." }, examples: { valid: { field: "note" }, invalid: {} },
  approval: { field: "guard", strict: "free" },
  links: { takes: ["followed"], gives: (stage) => stage, ways: ["with", "without"] },
  reads: (node) => [{ name: node.field as string, for: "rule", port: "with" }],
  run: (node, view) => ({ move: "go", port: view.reading(node.field as string).is === "value" ? "with" : "without" }),
};
/** An event the server would make once a bot was changed. */
const swapped: SignalEntry = {
  name: "swapped", since: "0.2.0", by: "server", options: () => ({ quiet: z.boolean().optional() }), form: [{ name: "quiet", control: "switch", optional: true }], approval: { quiet: "free" },
  guide: { line: "Another bot took over.", detail: "Only for the test that grows the registries." }, examples: { valid: {}, invalid: { quiet: 1 } },
};
const grown: ChannelLists = { ...channelLists, nodes: [...channelLists.nodes, gate], operators: [...channelLists.operators, seen], signals: [...channelLists.signals, swapped] };

const flow = (edit?: (node: (id: string) => FlowNode & Record<string, any>) => void): FlowDocument => {
  const one = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
  one.nodes.push({ id: "gate", type: "gate", field: "assignee" });
  one.links = one.links.filter(([from]) => from !== "order").concat([["order", "gate"], ["gate.with", "mute"], ["gate.without", "rules"]]);
  const rules = one.nodes.find(({ id }) => id === "rules")! as FlowNode & { cases: object[] };
  rules.cases = [{ port: "done", when: [{ field: "status", is: "seen", times: 3 }] }, { port: "opened", when: [{ field: "status", is: "seen", times: 2 }] }];
  one.links = one.links.filter(([from]) => !["rules.taken", "rules.news", "rules.noted"].includes(from));
  edit?.((id) => one.nodes.find((node) => node.id === id)!);
  return one;
};

describe("a type registered only here", () => {
  it("passes the validator and is in the catalog", () => {
    expect(validateFlow(flow(), grown)).toMatchObject({ ok: true });
    expect(channelCatalog(grown).lists.operators.at(-1)).toMatchObject({ name: "seen", form: [{ name: "times", control: "number" }] });
  });

  it("tells the page all it draws a step with, and nothing else has to", () => {
    expect(channelCatalog(grown).lists.nodes.at(-1)).toEqual({
      name: "gate", since: "0.2.0", icon: "signpost", label: "eventChannel.nodes.gate", help: "eventChannel.nodes.gate.help", guide: gate.guide,
      form: [{ name: "field", control: "field", label: "eventChannel.nodes.gate.option.field" }, { name: "strict", control: "switch", optional: true, label: "eventChannel.nodes.gate.option.strict" }],
      start: null, gives: { followed: "followed" }, ways: ["with", "without"],
      wayLabels: { with: "eventChannel.nodes.gate.way.with", without: "eventChannel.nodes.gate.way.without" },
    });
    expect(offered(flow(), grown)).toContain("order > gate");
  });

  it("refuses a way out it does not name", () => {
    const one = flow();
    one.links = one.links.map(([from, to]) => (from === "gate.with" ? ["gate.maybe", to] : [from, to]));
    expect(validateFlow(one, grown)).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.objectContaining({ code: "unknown-link", node: "gate", name: "maybe" })]) as unknown });
  });

  it("gives a flow an origin of events from inside, found by its name alone", () => {
    const one = flow((node) => { node("in").internal = { other_bot: { kind: "swapped", quiet: true } }; });
    expect(validateFlow(one, grown)).toMatchObject({ ok: true });
    expect(validateFlow({ ...one, nodes: one.nodes.map((node) => (node.id === "in" ? { ...node, internal: { a: { kind: "swapped" }, b: { kind: "swapped" } } } : node)) }, grown)).toMatchObject({ ok: false, problems: [{ code: "signal-repeated", name: "b" }] });
    expect(serverSignal(one, "swapped", grown)).toEqual({ type: "other_bot", options: { kind: "swapped", quiet: true } });
    expect(channelCatalog(grown).lists.signals.at(-1)).toMatchObject({ name: "swapped", label: "eventChannel.signals.swapped" });
  });

  it("needs a subject when it remembers one", () => {
    const form = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/contact-form.json", import.meta.url), "utf8")) as FlowDocument;
    form.nodes.push({ id: "rules", type: "decide", cases: [{ port: "go", when: [{ field: "topic", is: "seen", times: 2 }] }] });
    form.links = [["in", "rules"], ["rules.go", "call"]];
    expect(validateFlow(form, grown)).toMatchObject({ ok: false, problems: [{ code: "needs-subject", node: "rules" }] });
  });

  it("may follow just the steps the validator lets it follow", () => {
    expect(offered(flow(), grown)).toEqual(accepted(flow(), grown));
  });

  it("runs in the engine, with a memory of its own", () => {
    let state: SubjectState | null = null, at = 0;
    const send = (assigneeId: string | null = null) => {
      const body = { event: "OrderChanged", eventId: `e${++at}`, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "doing", assigneeId, region: "north", updatedAt: "2026-12-22T12:00:00Z" } };
      const [outcome] = decide(flow(), { body, header: () => undefined }, { now: 0, subject: () => state }, grown).outcomes;
      state = outcome!.subject!.after;
      return outcome!;
    };
    expect(send().effect).toMatchObject({ why: "no-case" });
    expect(send().effect).toMatchObject({ is: "wake" });
    expect(send().effect).toMatchObject({ is: "state", set: "closed" });
    expect(send()).toMatchObject({ subject: { after: { memory: { seen: 3 } } } });
    expect(send("9")).toMatchObject({ effect: { set: "silenced" }, steps: [{}, {}, { node: "gate", type: "gate", port: "with" }, {}] });
  });

  it("shows in the test mode", () => {
    const request = (at: number) => ({ body: JSON.stringify({ event: "OrderChanged", eventId: `t${at}`, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "doing", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z" } }) });
    const tested = simulate(flow(), [request(1), request(2)], { now: 0, lists: grown }).map((one) => (one.read ? one.events[0]! : null));
    expect(tested.map((event) => event!.effect.is)).toEqual(["ignored", "wake"]);
    expect(tested[1]!.steps).toContainEqual({ node: "gate", type: "gate", port: "without" });
    expect(tested[1]!.steps.find(({ node }) => node === "rules")!.checks).toContainEqual(expect.objectContaining({ port: "opened", is: "seen", held: true }));
  });

  it("is weighed by the approval rules", () => {
    const revision = (one: FlowDocument): ChannelRevision => ({ flow: one, connected: true, log: true, slots: {} });
    const lines = (edit: Parameters<typeof flow>[0]) => approvalCases(revision(flow()), { to: revision(flow(edit)) }, grown);
    expect(lines((node) => { node("rules").cases[0].when[0].times = 4; })).toEqual([{ case: "loosen", node: "rules", option: "cases", name: "done" }]);
    expect(lines((node) => { node("rules").cases[1].when[0].times = 1; })).toEqual([]);
    expect(lines((node) => { node("gate").field = "note"; })).toEqual([{ case: "loosen", node: "gate", option: "field" }]);
    expect(lines((node) => { node("gate").strict = true; })).toEqual([]);
    expect(lines((node) => { node("in").fields.assignee.path["*"] = "order.owner"; })).toEqual([{ case: "loosen", node: "in", option: "fields", name: "assignee" }]);
  });
});
