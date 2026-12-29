import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument, FlowLink, FlowNode } from "../../shared/event-channel.ts";
import { validateFlow } from "./format.ts";
import { routesTo } from "./routes-to.ts";

const FLOWS = new URL("../testing/fixtures/event-flows/format-1/", import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(name, FLOWS), "utf8")) as FlowDocument;

const is = (value: string, field = "status") => ({ field, is: "equals", value });
const decide = (id: string, cases: Record<string, object[]>): FlowNode => ({ id, type: "decide", cases: Object.entries(cases).map(([port, when]) => ({ port, when })) });
const wake = (id: string, ...slots: string[]): FlowNode => ({ id, type: "wake", to: slots.map((slot) => ({ slot })), fields: [], instructions: "Look." });

/** Work orders up to its subject, and from there on the steps given. */
function flow(nodes: FlowNode[], links: FlowLink[]): FlowDocument {
  const base = load("work-orders.json"), kept = base.nodes.filter(({ type }) => type === "source" || type === "subject"), subject = kept.find(({ type }) => type === "subject")!.id;
  const made = { ...base, nodes: [...kept, ...nodes], links: [...base.links.filter(([from, to]) => [from, to].every((id) => kept.some((one) => one.id === id.split(".")[0]))), ...links.map(([from, to]): FlowLink => [from === "start" ? subject : from, to])] };
  const checked = validateFlow(made);
  expect(checked.ok ? [] : checked.problems).toEqual([]);
  return made;
}

describe("what leads to each slot of a flow", () => {
  it("is every event where no rule is asked on the way", () => {
    expect(routesTo(flow([wake("call", "team")], [["start", "call"]]))).toEqual({ team: "all" });
    expect(routesTo(load("poll-orders.json"))).toEqual({ planner: "all" });
  });

  it("is the rules of the case, all together, and each case that gets there on its own", () => {
    const rules = decide("rules", { late: [is("canceled")], urgent: [is("new"), { field: "assignee", is: "filled" }], rest: [is("closed")] });
    expect(routesTo(flow([rules, wake("call", "team"), wake("other", "desk")], [["start", "rules"], ["rules.late", "call"], ["rules.urgent", "call"], ["rules.rest", "other"]]))).toEqual({
      team: [[is("canceled")], [is("new"), { field: "assignee", is: "filled" }]],
      desk: [[is("closed")]],
    });
  });

  it("adds up over two choices in a row, whatever is between them", () => {
    const nodes = [decide("first", { a: [is("new")], b: [is("doing")] }), decide("second", { c: [is("7", "assignee")] }), wake("call", "team")];
    expect(routesTo(flow(nodes, [["start", "first"], ["first.a", "second"], ["first.b", "second"], ["second.c", "call"]]))).toEqual({
      team: [[is("new"), is("7", "assignee")], [is("doing"), is("7", "assignee")]],
    });
  });

  it("says a way once, though two cases ask the same", () => {
    const rules = decide("rules", { a: [is("new")], b: [is("new")] });
    expect(routesTo(flow([rules, wake("call", "team")], [["start", "rules"], ["rules.a", "call"], ["rules.b", "call"]]))).toEqual({ team: [[is("new")]] });
  });

  it("counts the value that picks a slot as one more rule", () => {
    const call: FlowNode = { id: "call", type: "wake", by: "status", to: [{ value: "new", slot: "team" }, { value: "doing", slot: "desk" }, { value: "closed", slot: "team" }], fields: [], instructions: "Look." };
    expect(routesTo(flow([decide("rules", { a: [is("7", "assignee")] }), call], [["start", "rules"], ["rules.a", "call"]]))).toEqual({
      team: [[is("7", "assignee"), is("new")], [is("7", "assignee"), is("closed")]], desk: [[is("7", "assignee"), is("doing")]],
    });
  });

  it("says there are many, and does not list part of them, where the ways multiply", () => {
    const wide = (id: string, field: string) => decide(id, Object.fromEntries(Array.from({ length: 15 }, (_, at) => [`p${at}`, [is(`${field}-${at}`, "assignee")]])));
    const every = (from: string, to: string): FlowLink[] => Array.from({ length: 15 }, (_, at) => [`${from}.p${at}`, to]);
    const chain = ["a", "b", "c", "d", "e", "f"];
    const made = flow([...chain.map((id) => wide(id, id)), wake("call", "team")], [["start", "a"], ...chain.flatMap((id, at) => every(id, chain[at + 1] ?? "call"))]);
    const from = performance.now();
    expect(routesTo(made)).toEqual({ team: "many" });
    expect(performance.now() - from).toBeLessThan(1_000);
  });

  it("reads each flow this repository gives as an example", () => {
    const names = readdirSync(FLOWS);
    expect(names.length).toBeGreaterThan(5);
    for (const name of names) expect(Object.keys(routesTo(load(name))).length, name).toBeGreaterThan(0);
    expect(routesTo(load("repository.json"))).toEqual({ reviewer: [[{ field: "result", is: "equals", value: "failure" }]] });
    expect(routesTo(load("contact-form.json"))).toMatchObject({ sales: [[{ is: "equals", value: "sales" }]], press: [[{ is: "equals", value: "press" }]] });
  });
});
