import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { FlowDocument, FlowNode, FlowProblemCode } from "../../shared/event-channel.ts";
import { channelCatalog } from "./catalog.ts";
import { validateFlow } from "./format.ts";
import type { ChannelLists, NodeEntry, OperatorEntry } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";

const FLOWS = new URL("../testing/fixtures/event-flows/format-1/", import.meta.url);
const names = readdirSync(FLOWS).filter((name) => name.endsWith(".json")).sort();
const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(name, FLOWS), "utf8")) as FlowDocument;

type Edit = (flow: FlowDocument, node: (id: string) => FlowNode & Record<string, any>) => void;
function problems(name: string, edit: Edit, lists?: ChannelLists) {
  const flow = load(`${name}.json`);
  edit(flow, (id) => flow.nodes.find((node) => node.id === id)!);
  const result = validateFlow(flow, lists);
  return result.ok ? [] : result.problems;
}
const orders = (edit: Edit) => problems("work-orders", edit);

describe("a flow document", () => {
  it.each(names)("%s, kept from format 1, is still taken as it is", (name) => {
    const flow = load(name);
    expect(validateFlow(flow)).toEqual({ ok: true, flow, requires: "0.2.0" });
  });

  it("lets a person name any step, up to 60 letters", () => {
    const named = (name: unknown) => orders((flow) => { for (const node of flow.nodes) Object.assign(node, { name }); });
    expect(named("Fechar a ordem")).toEqual([]);
    expect(named("a".repeat(60))).toEqual([]);
    for (const bad of ["", "  ", "a".repeat(61), 7]) expect(named(bad), String(bad)).toContainEqual(expect.objectContaining({ code: "shape", node: "close", option: "name" }));
  });

  const refused: [string, FlowProblemCode, { node?: string; name?: string; option?: string }, Edit][] = [
    ["no source", "source-count", {}, (flow) => { flow.nodes.shift(); flow.links.shift(); }],
    ["two sources", "source-count", {}, (flow, node) => { flow.nodes.push({ ...node("in"), id: "in2" }); flow.links.push(["in2", "order"]); }],
    ["the same id twice", "duplicate-id", { node: "mute" }, (_flow, node) => { node("close").id = "mute"; }],
    ["a node nothing leads to", "loose-node", { node: "extra" }, (flow) => { flow.nodes.push({ id: "extra", type: "state", set: "noted" }); }],
    ["over 30 nodes", "too-many-nodes", {}, (flow) => { for (let i = 0; i < 24; i++) flow.nodes.push({ id: `n${i}`, type: "state", set: "noted" }); }],
    ["a loop", "cycle", {}, (flow, node) => { node("rules").cases.push({ port: "again", when: [{ field: "note", is: "null" }] }); flow.nodes.push({ id: "more", type: "decide", cases: [{ port: "back", when: [{ field: "note", is: "null" }] }] }); flow.links.push(["rules.again", "more"], ["more.back", "rules"]); }],
    ["a wait that leads nowhere", "dead-end", { node: "gather" }, (flow) => { flow.links.pop(); }],
    ["a link to no node", "unknown-link", { name: "nowhere" }, (flow) => { flow.links.push(["rules.noted", "nowhere"]); }],
    ["a link from no port", "unknown-link", { node: "rules", name: "odd" }, (flow) => { flow.links.push(["rules.odd", "mute"]); }],
    ["two links from a port", "port-taken", { node: "rules", name: "done" }, (flow) => { flow.links.push(["rules.done", "mute"]); }],
    ["a wait after a wait", "cannot-link", { node: "again" }, (flow) => { flow.links.pop(); flow.nodes.push({ id: "again", type: "wait", ms: 1 }); flow.links.push(["gather", "again"], ["again", "call"]); }],
    ["a second subject", "cannot-link", { node: "twice" }, (flow, node) => { flow.nodes.push({ ...node("order"), id: "twice" }); flow.links[1] = ["order", "twice"]; flow.links.push(["twice", "rules"]); }],
    ["a state with no subject", "needs-subject", { node: "close" }, (flow) => { flow.nodes.splice(1, 1); flow.links.splice(0, 2, ["in", "rules"]); }],
    ["changed on a field not kept", "not-kept", { node: "rules", name: "status" }, (_flow, node) => { delete node("order").keep; }],
    ["a field nobody named, in a rule", "unknown-field", { node: "rules", name: "nope" }, (_flow, node) => { node("rules").cases[0].when[0].field = "nope"; }],
    ["a field nobody named, in the notice", "unknown-field", { node: "call", name: "nope" }, (_flow, node) => { node("call").fields.push("nope"); }],
    ["a field nobody named, as the key", "unknown-field", { node: "order", name: "nope" }, (_flow, node) => { node("order").key = ["nope"]; }],
    ["a path for a type not taken", "unknown-event-type", { node: "in", name: "Gone" }, (_flow, node) => { node("in").fields.order.path.Gone = "x"; }],
    ["types with no place to read them", "shape", { node: "in", option: "event.types" }, (_flow, node) => { delete node("in").event.type; }],
    ["a key one type lacks", "key-not-in-type", { node: "order", name: "OrderChanged" }, (_flow, node) => { delete node("in").fields.order.path["*"]; }],
    ["someone's words kept", "field-not-allowed", { node: "order", name: "note" }, (_flow, node) => { node("order").keep.push("note"); }],
    ["a personal field kept", "field-not-allowed", { node: "order", name: "status" }, (_flow, node) => { node("in").fields.status.personal = true; }],
    ["an order that is no date", "field-not-allowed", { node: "order", name: "region" }, (_flow, node) => { node("order").order = "region"; }],
    ["above on a text", "field-not-allowed", { node: "rules", name: "note" }, (_flow, node) => { node("rules").cases[4].when[0] = { field: "note", is: "above", value: 1 }; }],
    ["a value the field never has", "bad-value", { node: "rules", name: "gone" }, (_flow, node) => { node("rules").cases[0].when[0].value = ["gone"]; }],
    ["a number read as a time in a field that is no date", "field-not-allowed", { node: "in", name: "order" }, (_flow, node) => { node("in").fields.order.read = ["epoch-seconds"]; }],
    ["a listed value its reading changes", "bad-value", { node: "in", name: "New" }, (_flow, node) => { Object.assign(node("in").fields.status, { read: ["lowercase"], values: ["New", "new", "closed", "canceled"] }); }],
    ["a case with no rule", "shape", { node: "rules" }, (_flow, node) => { node("rules").cases[0].when = []; }],
    ["the same port twice", "shape", { node: "rules" }, (_flow, node) => { node("rules").cases[1].port = "done"; }],
    ["a destination without its value", "destinations", { node: "call" }, (_flow, node) => { delete node("call").to[0].value; }],
    ["two destinations for one value", "destinations", { node: "call" }, (_flow, node) => { node("call").to[1].value = "NORTH"; }],
    ["several destinations and nothing to choose by", "destinations", { node: "call" }, (_flow, node) => { delete node("call").by; }],
    ["an unknown node type", "unknown-entry", { node: "gather", name: "delay" }, (_flow, node) => { node("gather").type = "delay"; }],
    ["an unknown operator", "unknown-entry", { node: "rules", name: "starts-with" }, (_flow, node) => { node("rules").cases[0].when[0].is = "starts-with"; }],
    ["an unknown way to prove the caller", "unknown-entry", { node: "in", name: "oauth" }, (_flow, node) => { node("in").auth.kind = "oauth"; }],
    ["an unknown kind of field", "unknown-entry", { node: "in", name: "money" }, (_flow, node) => { node("in").fields.order.kind = "money"; }],
    ["an unknown option", "unknown-option", { node: "gather", name: "until" }, (_flow, node) => { node("gather").until = "x"; }],
    ["an unknown option of the document", "unknown-option", { name: "owner" }, (flow) => { (flow as unknown as Record<string, unknown>).owner = "x"; }],
    ["a wait over ten minutes", "shape", { node: "gather", option: "ms" }, (_flow, node) => { node("gather").ms = 600_001; }],
    ["too many notices a minute", "shape", { node: "call", option: "perMinute" }, (_flow, node) => { node("call").perMinute = 121; }],
    ["too many notices a day", "shape", { option: "perDay" }, (flow) => { flow.perDay = 10_001; }],
    ["instructions too long", "shape", { node: "call", option: "instructions" }, (_flow, node) => { node("call").instructions = "x".repeat(20_001); }],
    ["a document too big", "too-big", {}, (_flow, node) => { node("call").instructions = "x".repeat(66_000); }],
    ["an expression for a path", "shape", { node: "in" }, (_flow, node) => { node("in").fields.order.path["*"] = "order[?(@.id)]"; }],
    ["a secret in the instructions", "secret", { node: "call" }, (_flow, node) => { node("call").instructions = `Use ghp_${"a1B2".repeat(9)}`; }],
    ["a later format", "format", {}, (flow) => { (flow as { format: number }).format = 2; }],
  ];
  it.each(refused)("is refused for %s", (_what, code, where, edit) => {
    expect(orders(edit)).toContainEqual(expect.objectContaining({ code, ...where, message: expect.stringMatching(/\S/) }));
  });

  it("is refused whole when it is no object at all", () => {
    for (const input of [null, "x", [], 3]) expect(validateFlow(input)).toEqual({ ok: false, problems: [expect.objectContaining({ code: "shape" })] });
  });

  it("is refused, not a crash, when it nests without end", () => {
    const deep: unknown = JSON.parse("[".repeat(3_000) + "]".repeat(3_000));
    expect(problems("poll-orders", (_flow, node) => { node("in").poll.call.args = { deep }; })).toEqual([expect.objectContaining({ code: "too-big" })]);
  });

  it("holds no secret in what a call sends, only the place of the last value", () => {
    const send = (args: object) => problems("poll-orders", (_flow, node) => { node("in").poll.call.args = args; });
    expect(send({ filter: { api_key: "plainwords" } })).toContainEqual(expect.objectContaining({ code: "secret", node: "in", name: "api_key" }));
    expect(send({ page_token: "@cursor", status: "open" })).toEqual([]);
  });

  it("refuses a script a poll could never run, when it is saved", () => {
    const script = (code: string) => problems("poll-orders", (_flow, node) => { node("in").poll.call = { kind: "script", code }; });
    expect(script("return tools.app('orders', 'ORDERS_LIST', {});")).toEqual([]);
    for (const code of ["return tools[args.name]();", "return ask.ai('which?');", "return ("]) expect(script(code), code).toContainEqual(expect.objectContaining({ code: "shape", node: "in", option: "poll.call.code" }));
  });

  it("refuses an app tool that does more than read, by its name, alone or in a script", () => {
    const call = (one: object) => problems("poll-orders", (_flow, node) => { node("in").poll.call = one; });
    const app = (name: string, tool: string) => call({ kind: "app", app: name, tool });
    expect(app("gmail", "gmail.search_emails")).toEqual([]);
    for (const [name, tool] of [["orders", "ORDERS_DELETE_ORDER"], ["orders", "OTHER_LIST"], ["gmail_send", "GMAIL_SEND_GET_WELL_CARD"], ["orders", "COMPOSIO_MULTI_EXECUTE_TOOL"]]) {
      expect(app(name!, tool!), tool).toContainEqual(expect.objectContaining({ code: "shape", node: "in", option: "poll.call.tool", message: expect.stringContaining(tool!) }));
    }
    expect(call({ kind: "script", code: "await tools.app('orders', 'ORDERS_DELETE_ORDER', {}); return [];" })).toContainEqual(expect.objectContaining({ option: "poll.call.code", message: expect.stringContaining("ORDERS_DELETE_ORDER") }));
  });

  it("refuses an MCP tool whose own name does not begin by reading", () => {
    const tool = (name: string) => problems("poll-orders", (_flow, node) => { node("in").poll.call = { kind: "mcp", server: "orders", tool: name }; });
    for (const name of ["list_orders", "searchOrders", "get-order"]) expect(tool(name), name).toEqual([]);
    for (const name of ["delete_order", "orders_list", "show_orders"]) expect(tool(name), name).toContainEqual(expect.objectContaining({ code: "shape", node: "in", option: "poll.call.tool", message: expect.stringContaining(name) }));
  });

  it("without a subject takes a rule and a destination, and refuses changed", () => {
    expect(validateFlow(load("contact-form.json")).ok).toBe(true);
    expect(problems("contact-form", (flow) => {
      flow.nodes.push({ id: "rules", type: "decide", cases: [{ port: "go", when: [{ field: "topic", is: "changed" }] }] });
      flow.links = [["in", "rules"], ["rules.go", "call"]];
    })).toContainEqual(expect.objectContaining({ code: "not-kept", node: "rules" }));
  });

  it("from a newer DmzBot says what is missing and which version has it", () => {
    const newer = orders((flow, node) => { flow.requires = { dmzbot: "9.1.0" }; node("gather").type = "enrich"; });
    expect(newer).toContainEqual(expect.objectContaining({ code: "unknown-entry", list: "nodes", name: "enrich", requires: "9.1.0", message: expect.stringContaining("9.1.0") }));
    const byHand = orders((_flow, node) => { node("gather").type = "enrich"; }).find((one) => one.code === "unknown-entry")!;
    expect(byHand.message).toContain("enrich");
    expect(byHand).not.toHaveProperty("requires");
  });
});

describe("a new type", () => {
  const operator: OperatorEntry = {
    approval: { value: "guard" }, test: () => true, name: "longer-than", since: "0.2.0", kinds: ["text"], options: () => ({ value: z.number().int() }),
    form: [{ name: "value", control: "number" }], guide: { line: "Longer than a number of characters.", detail: "Only for the test that grows a registry." },
    examples: { valid: { value: 3 }, invalid: { value: "x" } },
  };
  const node: NodeEntry = {
    approval: { field: "free" }, run: () => ({ move: "go" }), name: "tag", since: "0.2.0", icon: "bell", options: () => ({ field: z.string() }), form: [{ name: "field", control: "field" }],
    guide: { line: "Passes an event on.", detail: "Only for the test that grows a registry." }, examples: { valid: { field: "note" }, invalid: {} },
    links: { takes: ["followed"], gives: (stage) => stage },
  };
  const grown: ChannelLists = { ...channelLists, nodes: [...channelLists.nodes, node], operators: [...channelLists.operators, operator] };
  const use: Edit = (flow, get) => {
    get("rules").cases[4].when[0] = { field: "note", is: "longer-than", value: 3 };
    flow.nodes.push({ id: "tag", type: "tag", field: "note" });
    flow.links[1] = ["order", "tag"];
    flow.links.push(["tag", "rules"]);
  };

  it("is taken, checked and described from its entry alone", () => {
    expect(problems("work-orders", use, grown)).toEqual([]);
    expect(problems("work-orders", use)).toContainEqual(expect.objectContaining({ code: "unknown-entry", name: "tag" }));
    expect(problems("work-orders", (flow, get) => { use(flow, get); get("tag").field = "nope"; }, grown)).toContainEqual(expect.objectContaining({ code: "unknown-field", node: "tag", name: "nope" }));
    expect(channelCatalog(grown).lists.nodes.at(-1)).toMatchObject({ name: "tag", label: "eventChannel.nodes.tag", form: [{ name: "field", label: "eventChannel.nodes.tag.option.field" }] });
  });
});
