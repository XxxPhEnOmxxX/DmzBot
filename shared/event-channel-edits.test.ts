import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import type { FlowDocument } from "./event-channel.ts";
import { type ChannelContent, type ChannelEdit, editChannel, NEW_CHANNEL } from "./event-channel-edits.ts";

const flow: FlowDocument = {
  format: 1, id: "orders", version: "1.0.0", name: "Orders", perDay: 9,
  nodes: [{ id: "in", type: "source", mode: "post", fields: { order: "id" } }, { id: "rules", type: "decide", cases: [{ port: "new" }, { port: "done" }] }, { id: "call", type: "wake", slot: "team", perMinute: 2 }],
  links: [["in", "rules"], ["rules.new", "call"]],
};
const before: ChannelContent = { flow, slots: { team: { bots: ["a"] } }, log: true };
const after = (...edits: ChannelEdit[]) => { const { content, refused } = editChannel(before, edits); expect(refused).toEqual([]); return content; };

it("adds a step and links it, also while the flow is not whole", () => {
  const { flow: next } = after({ add: { id: "quiet", type: "state" } }, { link: ["rules.done", "quiet"] });
  expect(next.nodes.at(-1)).toEqual({ id: "quiet", type: "state" });
  expect(next.links).toEqual([...flow.links, ["rules.done", "quiet"]]);
  expect(editChannel(NEW_CHANNEL, [{ add: { id: "in", type: "source" } }]).content.flow.nodes).toEqual([{ id: "in", type: "source" }]);
});

it("sets whole options and gives one back its default", () => {
  expect(after({ set: "in", options: { fields: { note: "text" }, mode: null } }).flow.nodes[0]).toEqual({ id: "in", type: "source", fields: { note: "text" } });
});

it("moves a way out that is linked again, and unlinks", () => {
  expect(after({ link: ["rules.new", "in"] }).flow.links).toEqual([["in", "rules"], ["rules.new", "in"]]);
  expect(after({ unlink: ["rules.new", "call"] }).flow.links).toEqual([["in", "rules"]]);
});

it("takes a step's links with it, in and out", () => {
  expect(after({ remove: "rules" }).flow).toMatchObject({ nodes: [{ id: "in" }, { id: "call" }], links: [] });
});

it("changes the channel and who fills a slot", () => {
  const next = after({ channel: { name: "Repairs", perDay: null, log: false } }, { slot: "team", to: null }, { slot: "north", to: { team: "north" } });
  expect(next).toMatchObject({ flow: { name: "Repairs" }, slots: { north: { team: "north" } }, log: false });
  expect(next.flow).not.toHaveProperty("perDay");
  expect(next.slots).not.toHaveProperty("team");
  expect(after({ channel: { log: false } }).flow).toEqual(flow);
  expect(editChannel({ ...before, log: false }, [{ channel: { name: "Repairs" } }]).content.log).toBe(false);
});

it("leaves out what does not fit, says which it was, and applies the rest", () => {
  const { content, refused } = editChannel(before, [
    { add: { id: "call", type: "state" } }, { set: "gone", options: { slot: "x" } }, { set: "call", options: { type: "state", slot: "x" } },
    { remove: "gone" }, { unlink: ["call", "in"] }, { channel: { name: "Repairs" } }, { unlink: ["rules.done", "call"] },
  ]);
  expect(refused).toEqual([
    { at: 0, why: "node-exists", node: "call" }, { at: 1, why: "no-node", node: "gone" }, { at: 2, why: "keeps-type", node: "call" },
    { at: 3, why: "no-node", node: "gone" }, { at: 4, why: "no-link", node: "call", link: ["call", "in"] }, { at: 6, why: "no-link", node: "rules", link: ["rules.done", "call"] },
  ]);
  expect(content).toEqual({ ...before, flow: { ...flow, name: "Repairs" } });
});

it("undoes the last one by applying the rest again, since what it was given stays as it was", () => {
  const copy = structuredClone(before), edits: ChannelEdit[] = [{ set: "call", options: { perMinute: 5 } }, { remove: "rules" }];
  after(...edits);
  expect(before).toEqual(copy);
  expect(after(...edits.slice(0, 1)).flow.nodes).toMatchObject([{ id: "in" }, { id: "rules" }, { id: "call", perMinute: 5 }]);
});

it("needs nothing but the types of a flow, so a page carries no more than this", () => {
  const imports = (name: string) => [...readFileSync(new URL(`./${name}.ts`, import.meta.url), "utf8").matchAll(/\bfrom "([^"]+)"|\bimport\(/g)].map(([, from]) => from);
  expect(imports("event-channel-edits")).toEqual(["./event-channel.ts"]);
  expect(imports("event-channel")).toEqual([]);
});
