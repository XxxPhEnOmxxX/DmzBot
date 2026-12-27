import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { ApprovalLine, FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import { approvalCases, type ChannelRevision } from "./diff.ts";
import { validateFlow } from "./format.ts";
import type { ChannelLists } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const revision = (flow: FlowDocument, more: Partial<ChannelRevision> = {}): ChannelRevision => ({ flow, connected: true, log: true, slots: { "north-team": { bots: ["a"] }, "south-team": { unit: "south" } }, ...more });
type Edit = (node: (id: string) => FlowNode & Record<string, any>, flow: FlowDocument, revision: ChannelRevision) => void;

function change(name: string, edit: Edit, lists?: ChannelLists): ApprovalLine[] {
  const flow = load(name), after = revision(flow);
  edit((id) => flow.nodes.find((node) => node.id === id)!, flow, after);
  expect(validateFlow(flow, lists)).toMatchObject({ ok: true });
  return approvalCases(revision(load(name)), { to: after }, lists);
}

const SCRIPT = { kind: "script", code: "return [];" };
type Row = [what: string, flow: string, edit: Edit, line: ApprovalLine];
const asks: Row[] = [
  ["another call in the poll", "poll-orders", (node) => { node("in").poll.call = SCRIPT; }, { case: "connect", node: "in", option: "poll.call" }],
  ["another argument in the poll's call", "poll-orders", (node) => { node("in").poll.call.args = { all: true }; }, { case: "connect", node: "in", option: "poll.call" }],
  ["another bot's access in the poll", "poll-orders", (node) => { node("in").poll.as = "other"; }, { case: "connect", node: "in", option: "poll.as" }],
  ["another bot in a slot", "work-orders", (_node, _flow, after) => { after.slots["north-team"] = { bots: ["a", "b"] }; }, { case: "destination", name: "north-team" }],
  ["another group in a slot", "work-orders", (_node, _flow, after) => { after.slots["south-team"] = { unit: "west" }; }, { case: "destination", name: "south-team" }],
  ["another path for the field that picks the destination", "work-orders", (node) => { node("in").fields.region.path["*"] = "order.area"; }, { case: "destination", node: "in", option: "fields", name: "region" }],
  ["another reading for it", "work-orders", (node) => { node("in").fields.region.read = ["trim", "lowercase"]; }, { case: "destination", node: "in", option: "fields", name: "region" }],
  ["another field to pick by", "work-orders", (node) => { node("call").by = "assignee"; }, { case: "destination", node: "call", option: "by" }],
  ["a new destination", "work-orders", (node) => { node("call").to.push({ value: "west", slot: "north-team" }); }, { case: "destination", node: "call", option: "to", name: "west" }],
  ["another slot for a value", "work-orders", (node) => { node("call").to[0].slot = "south-team"; }, { case: "destination", node: "call", option: "to", name: "north" }],
  ["a new wake", "work-orders", (node, flow) => { flow.nodes.push({ ...node("call"), id: "call-2", fields: ["order"] }); flow.links.find(([from]) => from === "rules.news")![1] = "call-2"; }, { case: "destination", node: "call-2" }],
  ["a way moved to another wake", "work-orders", (node, flow) => { flow.nodes.push({ ...node("call"), id: "call-2", fields: ["order"] }); flow.links.find(([from]) => from === "rules.news")![1] = "call-2"; }, { case: "destination", node: "rules", name: "news" }],
  ["a personal field in the notice", "contact-form", (node) => { node("call").fields.push("phone"); }, { case: "personal", node: "call", option: "fields", name: "phone" }],
  ["a field of the notice that becomes text", "work-orders", (node, flow) => { node("in").fields.order.kind = "id"; node("in").fields.status = { kind: "text", path: node("in").fields.status.path }; delete node("order").keep; node("rules").cases.splice(3, 1); flow.links = flow.links.filter(([from]) => from !== "rules.news"); }, { case: "personal", node: "in", option: "fields", name: "status" }],
  ["a text that gains the personal mark", "contact-form", (node) => { node("in").fields.words.personal = true; }, { case: "personal", node: "in", option: "fields", name: "words" }],
  ["another path for a text in the notice", "work-orders", (node) => { node("in").fields.note.path.NoteAdded = "note.html"; }, { case: "personal", node: "in", option: "fields", name: "note" }],
  ["more notices a minute", "work-orders", (node) => { node("call").perMinute = 21; }, { case: "loosen", node: "call", option: "perMinute" }],
  ["more notices a minute than the default", "contact-form", (node) => { delete node("call").perMinute; }, { case: "loosen", node: "call", option: "perMinute" }],
  ["the author told later that nobody is free", "work-orders", (node) => { node("call").tellAfterMinutes = 11; }, { case: "loosen", node: "call", option: "tellAfterMinutes" }],
  ["more subjects waiting for a bot", "work-orders", (node) => { node("call").maxWaiting = 101; }, { case: "loosen", node: "call", option: "maxWaiting" }],
  ["more notices a day", "work-orders", (_node, flow) => { flow.perDay = 501; }, { case: "loosen", option: "perDay" }],
  ["more notices a day for each subject", "work-orders", (node) => { node("order").perDay = 51; }, { case: "loosen", node: "order", option: "perDay" }],
  ["a case that closes taken out", "work-orders", (node, flow) => { node("rules").cases.shift(); flow.nodes = flow.nodes.filter(({ id }) => id !== "close"); flow.links = flow.links.filter(([, to]) => to !== "close"); }, { case: "loosen", node: "rules", option: "cases", name: "done" }],
  ["a case that closes edited", "work-orders", (node) => { node("rules").cases[0].when[0].value = ["closed"]; }, { case: "loosen", node: "rules", option: "cases", name: "done" }],
  ["a case that silences put later", "work-orders", (node) => { const [done, taken, opened, ...rest] = node("rules").cases; node("rules").cases = [done, opened, taken, ...rest]; }, { case: "loosen", node: "rules", option: "cases", name: "taken" }],
  ["a new case before it", "work-orders", (node) => { node("rules").cases.unshift({ port: "skip", when: [{ field: "note", is: "filled" }] }); }, { case: "loosen", node: "rules", option: "cases", name: "done" }],
  ["its way out moved", "work-orders", (_node, flow) => { flow.links.find(([from]) => from === "rules.taken")![1] = "close"; flow.nodes = flow.nodes.filter(({ id }) => id !== "mute"); }, { case: "loosen", node: "rules", name: "taken" }],
  ["a state that no longer silences", "work-orders", (node) => { node("mute").set = "noted"; }, { case: "loosen", node: "mute", option: "set" }],
  ["another path for a field it uses", "work-orders", (node) => { node("in").fields.assignee.path["*"] = "order.owner"; }, { case: "loosen", node: "in", option: "fields", name: "assignee" }],
  ["a value it uses no longer listed by the field", "work-orders", (node) => { node("in").fields.status.values.splice(1, 1); }, { case: "loosen", node: "in", option: "fields", name: "status" }],
  ["a type of event no longer taken", "work-orders", (node, flow) => { node("in").event.types = ["OrderChanged"]; for (const field of Object.values(node("in").fields) as any[]) delete field.path.NoteAdded; delete node("in").fields.note; node("rules").cases.pop(); node("call").fields = ["order"]; flow.links = flow.links.filter(([from]) => from !== "rules.noted"); }, { case: "loosen", node: "in", option: "event.types", name: "NoteAdded" }],
  ["another key for the subjects", "work-orders", (node) => { node("order").key = ["order", "region"]; }, { case: "loosen", node: "order", option: "key" }],
  ["no order any more", "work-orders", (node) => { delete node("order").order; }, { case: "loosen", node: "order", option: "order" }],
  ["a silence forgotten sooner", "work-orders", (node) => { node("order").idleHours = 24; }, { case: "loosen", node: "order", option: "idleHours" }],
  ["another way for the caller to prove itself", "work-orders", (node) => { node("in").auth = { kind: "path-secret" }; }, { case: "loosen", node: "in", option: "auth" }],
  ["the log turned off", "work-orders", (_node, _flow, after) => { after.log = false; }, { case: "loosen", option: "log" }],
];

const free: [what: string, flow: string, edit: Edit][] = [
  ["nothing at all", "work-orders", () => {}],
  ["a name, a version", "work-orders", (_node, flow) => { flow.name = "Outro nome"; flow.version = "1.1.0"; }],
  ["the instructions", "work-orders", (node) => { node("call").instructions = "Leia a ordem."; }],
  ["the tools it needs", "work-orders", (node) => { node("call").needs = []; }],
  ["how a group shares", "work-orders", (node) => { node("call").distribute = "round-robin"; }],
  ["fewer notices", "work-orders", (node, flow) => { node("call").perMinute = 5; flow.perDay = 100; }],
  ["a shorter line for a bot, told sooner", "work-orders", (node) => { node("call").tellAfterMinutes = 1; node("call").maxWaiting = 1; }],
  ["the default line written out", "work-orders", (node) => { node("call").tellAfterMinutes = 10; node("call").maxWaiting = 100; }],
  ["the default written out", "alarms", (node, flow) => { node("call").perMinute = 20; flow.perDay = 500; }],
  ["fewer notices a day for each subject, or the default written out", "work-orders", (node) => { node("order").perDay = 10; }],
  ["the default a day for each subject written out", "work-orders", (node) => { node("order").perDay = 50; }],
  ["a wait", "work-orders", (node) => { node("gather").ms = 0; }],
  ["when a subject closes by itself, or its conversation", "work-orders", (node) => { node("order").idleHours = "never"; node("order").conversation = "per-event"; }],
  ["a shorter life for subjects nothing silences", "alarms", (node) => { node("alarm").idleHours = 1; }],
  ["what a subject keeps, its label and what a busy one does", "work-orders", (node) => { Object.assign(node("order"), { memory: "disposable", label: "Pedido", onBusy: "wait" }); }],
  ["a subject fewer people read, or the default written out", "work-orders", (node) => { node("order").about = "group"; }],
  ["the default life written out", "work-orders", (node) => { delete node("order").idleHours; }],
  ["one destination less", "work-orders", (node) => { node("call").to.pop(); }],
  ["a field less, or a plain one more, in the notice", "work-orders", (node) => { node("call").fields = ["order", "status", "region"]; }],
  ["a new case after the ones that protect", "work-orders", (node, flow) => { node("rules").cases.splice(2, 0, { port: "noregion", when: [{ field: "region", is: "null" }] }); flow.links.push(["rules.noregion", "gather"]); }],
  ["a case that wakes edited or taken out", "work-orders", (node, flow) => { node("rules").cases[2].when[0].value = "doing"; node("rules").cases.splice(3, 1); flow.links = flow.links.filter(([from]) => from !== "rules.news"); }],
  ["more events silenced", "work-orders", (node, flow) => { node("rules").cases.push({ port: "quiet", when: [{ field: "region", is: "null" }] }); flow.links.push(["rules.quiet", "mute"]); }],
  ["a step's name", "work-orders", (node) => { for (const id of ["in", "rules", "close", "call"]) node(id).name = "Outro nome"; }],
  ["one more type of event", "repository", (node) => { node("in").event.types.push("issues"); for (const name of ["repo", "action"]) expect(node("in").fields[name].path["*"]).toBeTruthy(); node("in").fields.number.path.issues = "issue.number"; }],
  ["a new field nobody uses yet", "work-orders", (node) => { node("in").fields.city = { kind: "text", path: { "*": "order.city" } }; }],
  ["another value a field may have", "work-orders", (node) => { node("in").fields.status.values.push("paused"); }],
];

describe("a change to a connected channel", () => {
  it.each(asks)("asks for %s", (_what, flow, edit, line) => {
    expect(change(flow, edit)).toContainEqual(line);
  });

  it.each(free)("does not ask for %s", (_what, flow, edit) => {
    expect(change(flow, edit)).toEqual([]);
  });

  it("asks when what a contact or a group says would be read by whoever uses the bot", () => {
    const about = (what?: string): FlowDocument => { const flow = load("work-orders"); Object.assign(flow.nodes.find(({ id }) => id === "order")!, what && { about: what }); expect(validateFlow(flow)).toMatchObject({ ok: true }); return flow; };
    const lines = (before?: string, after?: string) => approvalCases(revision(about(before)), { to: revision(about(after)) });
    for (const from of ["contact", "group"]) for (const to of ["item", undefined]) expect(lines(from, to)).toEqual([{ case: "loosen", node: "order", option: "about" }]);
    expect([lines("contact", "group"), lines(undefined, "contact"), lines("item", undefined)]).toEqual([[], [], []]);
  });

  describe("the limit of each subject is the one that holds at the bot woken, whichever step says it", () => {
    /** The step that follows the subject under another name, as if one were taken out and another put in. */
    const swapped = (flow: FlowDocument, perDay?: number): FlowDocument => ({
      ...flow,
      nodes: flow.nodes.map((node) => { if (node.id !== "order") return node; const { perDay: _old, ...rest } = node; return { ...rest, id: "order-2", ...(perDay ? { perDay } : {}) } as FlowNode; }),
      links: flow.links.map(([from, to]) => [from === "order" ? "order-2" : from, to === "order" ? "order-2" : to]),
    });
    const limited = (perDay: number) => { const flow = load("work-orders"); flow.nodes.find(({ id }) => id === "order")!.perDay = perDay; return flow; };
    const limits = (before: FlowDocument, after: FlowDocument) => {
      expect(validateFlow(after)).toMatchObject({ ok: true });
      return approvalCases(revision(before), { to: revision(after) }).filter(({ option }) => option === "perDay");
    };

    it("asks when another step takes its place without the lower limit, or with a higher one", () => {
      const line = [{ case: "loosen", node: "order-2", option: "perDay" }];
      expect(limits(limited(5), swapped(limited(5)))).toEqual(line);
      expect(limits(limited(5), swapped(limited(5), 6))).toEqual(line);
    });

    it("does not when the limit stays or gets lower", () => {
      expect(limits(limited(5), swapped(limited(5), 5))).toEqual([]);
      expect(limits(limited(80), swapped(limited(80)))).toEqual([]);
    });

    it("asks when a way to the bot no longer follows a subject", () => {
      const bare: FlowDocument = { ...load("contact-form") }, wake = bare.nodes.find(({ type }) => type === "wake")!, into = bare.links.find(([, to]) => to === wake.id)!;
      const followed: FlowDocument = { ...bare, nodes: [...bare.nodes, { id: "about", type: "subject", key: ["topic"], perDay: 5 } as FlowNode], links: [...bare.links.filter((link) => link !== into), [into[0], "about"], ["about", wake.id]] };
      expect(validateFlow(followed)).toMatchObject({ ok: true });
      expect(approvalCases(revision(followed), { to: revision(bare) })).toContainEqual({ case: "loosen", node: wake.id });
      expect(approvalCases(revision(bare), { to: revision(followed) })).toEqual([]);
    });
  });

  it("gives one line to one change", () => {
    const alone = asks.filter(([what]) => !/new wake|another wake|becomes text|no longer taken|taken out/.test(what));
    expect(alone.filter(([, flow, edit]) => change(flow, edit).length !== 1).map(([what]) => what)).toEqual([]);
  });

  it("asks the same while paused, and nothing while it is still a draft", () => {
    const flow = load("work-orders");
    flow.perDay = 9_000;
    expect(approvalCases(revision(load("work-orders"), { connected: false }), { to: revision(flow, { connected: false }) })).toEqual([]);
  });

  it("asks to connect, naming the personal data and the text it will send", () => {
    const flow = load("work-orders");
    expect(approvalCases(revision(flow, { connected: false }), { to: revision(flow) })).toEqual([{ case: "connect" }, { case: "personal", node: "call", option: "fields", name: "note" }]);
  });

  it("asks when a field of the notice loses the personal mark", () => {
    const marked = (personal: boolean) => { const flow = load("work-orders"); Object.assign(flow.nodes[0]!.fields as any, { region: { ...(flow.nodes[0]!.fields as any).region, ...(personal ? { personal } : {}) } }); (flow.nodes.at(-1)!.fields as string[]).push("region"); return revision(flow); };
    expect(approvalCases(marked(true), { to: marked(false) })).toEqual([{ case: "personal", node: "in", option: "fields", name: "region" }]);
  });

  it("does not mind the order of the bots in a slot", () => {
    const flow = load("alarms"), slots = (...bots: string[]) => ({ "on-call": { bots } });
    expect(approvalCases(revision(flow, { slots: slots("a", "b") }), { to: revision(flow, { slots: slots("b", "a") }) })).toEqual([]);
  });

  it("asks to delete it or its history, but not a draft", () => {
    for (const what of ["channel", "history"] as const) {
      expect(approvalCases(revision(load("work-orders")), { delete: what })).toEqual([{ case: "delete", name: what }]);
      expect(approvalCases(revision(load("work-orders"), { connected: false }), { delete: what })).toEqual([]);
    }
  });

  it("asks when an option was never classified", () => {
    const lists: ChannelLists = { ...channelLists, nodes: channelLists.nodes.map((node) => (node.name === "wait" ? { ...node, approval: {} } : node)) };
    expect(change("work-orders", (node) => { node("gather").ms = 1; }, lists)).toEqual([{ case: "loosen", node: "gather", option: "ms" }]);
  });
});

describe("events from inside, on a connected channel", () => {
  type Node = FlowNode & Record<string, any>;
  /** Work orders whose bot may hand the order over. */
  const inside = (edit: (node: (id: string) => Node, flow: FlowDocument) => void = () => {}) => {
    const flow = load("work-orders"), node = (id: string) => flow.nodes.find((one) => one.id === id) as Node;
    node("in").internal = { hand_over: { kind: "bot" } };
    node("in").fields.region.path.hand_over = "region";
    edit(node, flow);
    expect(validateFlow(flow)).toMatchObject({ ok: true });
    return flow;
  };
  const lines = (before: FlowDocument, after: FlowDocument) => approvalCases(revision(before), { to: revision(after) });
  const asksFor = (which: string, name: string): ApprovalLine => ({ case: which, node: "in", option: "fields", name }) as ApprovalLine;

  it("ask for a text the bot may now send to who is woken, with the type that brings it or later", () => {
    const text = inside((node) => { node("in").fields.note.path.hand_over = "summary"; });
    expect(lines(inside(), text)).toEqual([asksFor("loosen", "note"), asksFor("personal", "note")]);
    expect(lines(load("work-orders"), text)).toEqual([{ case: "loosen", node: "in", option: "internal", name: "hand_over" }, asksFor("personal", "note")]);
    expect(lines(text, text)).toEqual([]);
  });

  it("say once a text that is new to the notice too", () => {
    const quiet = load("work-orders");
    (quiet.nodes.find(({ id }) => id === "call") as Node).fields = ["order"];
    const all = lines(quiet, inside((node) => { node("in").fields.note.path.hand_over = "summary"; }));
    expect(all.filter((line) => line.case === "personal")).toEqual([{ case: "personal", node: "call", option: "fields", name: "note" }]);
  });

  it("do not say a text no notice has", () => {
    const quiet = (edit?: (node: (id: string) => Node) => void) => inside((node) => { node("call").fields = ["order"]; edit?.(node); });
    expect(lines(quiet(), quiet((node) => { node("in").fields.note.path.hand_over = "summary"; }))).toEqual([asksFor("loosen", "note")]);
  });

  it("ask before a bot may pick the destination", () => {
    const without = inside((node) => { delete node("in").fields.region.path.hand_over; });
    expect(lines(without, inside())).toEqual([asksFor("loosen", "region")]);
  });

  it("ask for a higher limit also when another step takes the place of the one that had it", () => {
    const limited = (perDay: number | undefined, id = "order") => inside((node, flow) => {
      if (perDay !== undefined) node("order").internalPerDay = perDay;
      node("order").id = id;
      flow.links = flow.links.map(([from, to]) => [from === "order" ? id : from, to === "order" ? id : to]);
    });
    const higher = (after: FlowDocument, before: FlowDocument) => lines(before, after).filter(({ option }) => option === "internalPerDay");
    expect(higher(limited(undefined, "order-2"), limited(5))).toEqual([{ case: "loosen", node: "order-2", option: "internalPerDay" }]);
    expect(higher(limited(20, "order-2"), limited(50))).toEqual([]);
    expect(higher(limited(11), limited(undefined))).toEqual([{ case: "loosen", node: "order", option: "internalPerDay" }]);
  });
});
