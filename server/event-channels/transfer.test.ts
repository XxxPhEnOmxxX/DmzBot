import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { FLOW_MAX_BYTES, type FlowDocument } from "../../shared/event-channel.ts";
import { applyEdits, NEW_CHANNEL } from "./edits.ts";
import { documentShape } from "./format.ts";
import type { ChannelLists } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";
import { exportFlow, fileName, importedContent, otherFlow, readFlowFile, textsOf, valuesOf } from "./transfer.ts";

const FLOWS = new URL("../testing/fixtures/event-flows/format-1/", import.meta.url);
const names = readdirSync(FLOWS).sort();
const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(name, FLOWS), "utf8")) as FlowDocument;
const written = (flow: FlowDocument, held: readonly string[] = [], lists?: ChannelLists): string => {
  const file = exportFlow(flow, held, lists);
  if (!file.ok) throw new Error(JSON.stringify(file.problems));
  return file.text;
};
const taken = (text: string, lists?: ChannelLists): FlowDocument => {
  const read = readFlowFile(text, lists);
  if (!read.ok) throw new Error(JSON.stringify(read.problems));
  return read.flow;
};
const KEY = ["sk-ant-api03", "abcdefghijklmnopqrstuvwxyz0123456789"].join("-");

describe("a flow as a file", () => {
  it.each(names)("%s comes back the same, byte by byte", (name) => {
    const flow = load(name), first = written(flow), back = taken(first);
    expect(JSON.stringify(back)).toBe(JSON.stringify(flow));
    expect(written(back)).toBe(first);
  });

  it("carries every key a document may have", () => {
    const flow = load("shared-inbox.json");
    expect(Object.keys(flow).sort(), "a key the format takes is missing from the flow this checks with").toEqual(Object.keys(documentShape.shape).filter((key) => key !== "requires").sort());
    expect(taken(written(flow))).toEqual(flow);
  });

  it("is the same file whatever order the edits left the document's keys in", () => {
    const { format, id, version, name, perDay, nodes, links } = load("shared-inbox.json");
    expect(written({ links, nodes, perDay, name, version, id, format } as FlowDocument)).toBe(written(load("shared-inbox.json")));
  });

  it("says the newest DmzBot its types need, and nothing of where it came from", () => {
    const { requires, ...rest } = JSON.parse(written(load("work-orders.json"))) as FlowDocument;
    expect(requires).toEqual({ dmzbot: "0.2.0" });
    expect(Object.keys(rest).sort()).toEqual(["format", "id", "links", "name", "nodes", "perDay", "version"]);
    const newer: ChannelLists = { ...channelLists, nodes: channelLists.nodes.map((entry) => (entry.name === "wait" ? { ...entry, since: "0.10.0" } : entry)) };
    expect(JSON.parse(written(load("work-orders.json"), [], newer)).requires).toEqual({ dmzbot: "0.10.0" });
  });

  it("is not written with a secret in it, by its shape or because the channel keeps it", () => {
    const shaped = load("work-orders.json"), kept = load("work-orders.json"), wake = (flow: FlowDocument) => flow.nodes.find(({ type }) => type === "wake")!;
    wake(shaped).instructions = `Call it with ${KEY}`;
    wake(kept).instructions = "Say sardine-and-olive to be let in.";
    for (const [file, code] of [[exportFlow(shaped), "secret"], [exportFlow(kept, ["sardine-and-olive"]), "kept-secret"]] as const) {
      expect(file).toMatchObject({ ok: false, problems: [{ code, node: "call" }] });
      expect(JSON.stringify(file)).not.toMatch(/sardine|sk-ant/);
    }
    expect(exportFlow(kept, ["another-secret-of-it"]).ok).toBe(true);
  });
});

describe("a file as a flow", () => {
  it("is refused for the same reason as the same flow from the page or a bot", () => {
    const wrong: ((flow: any) => void)[] = [
      (flow) => { flow.nodes[0].auth.kind = "oauth"; }, (flow) => { flow.links.pop(); }, (flow) => { flow.nodes[2].cases[0].when[0].is = "starts-with"; },
      (flow) => { flow.nodes[0].owner = "x"; }, (flow) => { flow.nodes.at(-1).instructions = KEY; },
    ];
    for (const spoil of wrong) {
      const flow = load("shared-inbox.json");
      spoil(flow);
      const edits = [{ channel: { name: flow.name, perDay: flow.perDay } }, ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link }))];
      const edited = applyEdits(NEW_CHANNEL, edits), read = readFlowFile(JSON.stringify(flow));
      expect(edited.ok).toBe(false);
      expect(read).toEqual(edited);
    }
  });

  it("names a type this DmzBot does not have, and the version the file says it needs", () => {
    const flow = load("work-orders.json") as FlowDocument;
    flow.nodes.find(({ id }) => id === "gather")!.type = "enrich";
    expect(readFlowFile(JSON.stringify({ ...flow, requires: { dmzbot: "0.9.0" } }))).toMatchObject({ ok: false, problems: [{ code: "unknown-entry", name: "enrich", requires: "0.9.0" }] });
    const plain = readFlowFile(JSON.stringify(flow));
    expect(plain).toMatchObject({ ok: false, problems: [{ code: "unknown-entry", name: "enrich" }] });
    expect(JSON.stringify(plain)).not.toContain("requires");
  });

  it("is refused when it is no JSON, no flow or too big, and may start with a byte order mark", () => {
    for (const text of ["", "{", "[]", "null", "\"x\""]) expect(readFlowFile(text), text).toMatchObject({ ok: false, problems: [{ code: "shape" }] });
    expect(readFlowFile(" ".repeat(FLOW_MAX_BYTES + 1))).toMatchObject({ ok: false, problems: [{ code: "too-big" }] });
    expect(taken(`\uFEFF${written(load("alarms.json"))}`)).toEqual(load("alarms.json"));
  });

  it("may be as big as a flow may, and is then written without the spaces", () => {
    const flow = load("shared-inbox.json"), wake = flow.nodes.find(({ id }) => id === "call")!, rules = flow.nodes.find(({ id }) => id === "rules")! as unknown as { cases: object[] };
    for (const id of ["more-a", "more-b"]) {
      flow.nodes.push({ ...wake, id, instructions: "x".repeat(20_000) });
      rules.cases.push({ port: id, when: [{ field: "said", is: "null" }] });
      flow.links.push([`rules.${id}`, id]);
    }
    wake.instructions = "x".repeat(19_000);
    const room = FLOW_MAX_BYTES - 100 - Buffer.byteLength(JSON.stringify(flow));
    flow.nodes.push({ id: "last", type: "wake", to: [{ slot: "last" }], fields: [], instructions: "x".repeat(room - 150) });
    rules.cases.push({ port: "last", when: [{ field: "said", is: "null" }] });
    flow.links.push(["rules.last", "last"]);
    expect(Buffer.byteLength(JSON.stringify(flow, null, 2))).toBeGreaterThan(FLOW_MAX_BYTES);
    const text = written(flow);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(FLOW_MAX_BYTES);
    expect(taken(text)).toEqual(flow);
  });

  it("brings no bot: a new channel's slots are empty, and one it updates keeps those the flow still names", () => {
    const flow = load("shared-inbox.json"), slots = { "first-sector": { bots: ["a"] }, "gone": { bots: ["b"] } };
    expect(importedContent(null, flow)).toEqual({ flow, slots: {}, log: true });
    expect(importedContent({ flow: load("work-orders.json"), slots, log: false }, flow)).toEqual({ flow, slots: { "first-sector": { bots: ["a"] } }, log: false });
    expect(readFlowFile(JSON.stringify({ ...flow, slots }))).toMatchObject({ ok: false, problems: [{ code: "unknown-option", name: "slots" }] });
  });

  it("keeps who asks the system for a poll", () => {
    const flow = load("poll-orders.json"), slots = { reader: { bots: ["a"] }, gone: { bots: ["b"] } };
    expect(importedContent({ flow, slots, log: true }, flow).slots).toEqual({ reader: { bots: ["a"] } });
  });

  it("shows every text to be followed, whole, the script of a poll included", () => {
    const flow = load("poll-orders.json"), source = flow.nodes.find(({ type }) => type === "source")! as unknown as { poll: { call: object } };
    source.poll.call = { kind: "script", code: "return [];" };
    expect(textsOf(taken(written(flow))).map(({ option, text }) => [option, text])).toEqual(expect.arrayContaining([["poll.call.code", "return [];"], ["instructions", expect.any(String)]]));
  });

  it("tells a file of another flow: by its id, or by its name when it was never given one", () => {
    const one = load("alarms.json"), made = { ...one, id: NEW_CHANNEL.flow.id };
    expect([otherFlow(one, { ...one, name: "Renamed" }), otherFlow(made, made)]).toEqual([null, null]);
    expect(otherFlow(one, { ...one, id: "stock" })).toEqual({ from: { id: one.id, name: one.name }, to: { id: "stock", name: one.name } });
    expect(otherFlow(made, { ...made, name: "Another" })).toMatchObject({ to: { name: "Another" } });
  });

  it("says which rules and destinations write values down, and which are personal, without the values", () => {
    const told = valuesOf(load("shared-inbox.json"));
    expect(told).toEqual([
      { node: "rules", field: "status", count: 1, personal: false }, { node: "rules", field: "contact", count: 2, personal: true },
      { node: "rules", field: "origin", count: 1, personal: false }, { node: "call", field: "sector", count: 2, personal: false },
    ]);
    expect(JSON.stringify(told)).not.toContain("0000");
  });

  it("is named after its flow, in plain letters", () => {
    const flow = load("alarms.json");
    expect([fileName({ ...flow, name: "Ordens de serviço \"/..\r\n" }), fileName({ ...flow, id: "alarms", name: "日本" })]).toEqual(["ordens-de-servico.json", "alarms.json"]);
  });
});
