import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { type FlowDocument, waysOut } from "../../shared/event-channel.ts";
import { channelCatalog } from "./catalog.ts";
import { channelLists } from "./registry/index.ts";
import { accepted, offered } from "./testing/next-steps.ts";

const FLOWS = ["contact-form", "poll-orders", "repository", "stock", "work-orders"];
const load = (name: string) => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const { nodes } = channelCatalog().lists;

it.each(FLOWS)("says enough to offer in %s just the next steps the validator takes", (name) => {
  const next = offered(load(name), channelLists);
  expect(next).toEqual(accepted(load(name), channelLists));
  expect(next.length).toBeGreaterThan(0);
});

it("says where a flow starts, what each step hands on and where it ends", () => {
  expect(nodes.filter(({ start }) => start !== null).map(({ name, start }) => [name, start])).toEqual([["source", "body"]]);
  expect(nodes.find(({ name }) => name === "decide")!.gives).toEqual({ body: "event", item: "event", event: "event", followed: "followed" });
  expect(nodes.filter(({ start, gives }) => start === null && Object.values(gives).every((stage) => stage === null)).map(({ name }) => name)).toEqual(["state", "wake"]);
});

it("is plain data: what the page gets is what the server has", () => {
  expect(JSON.parse(JSON.stringify(channelCatalog()))).toEqual(channelCatalog());
});

it("finds a step's ways out in its own options, also while it is half written", () => {
  const rules = load("work-orders").nodes.find(({ id }) => id === "rules")!, { ways } = nodes.find(({ name }) => name === "decide")!;
  expect(waysOut(ways, rules)).toEqual(["done", "taken", "opened", "news", "noted"]);
  expect([waysOut(ways, { id: "a", type: "decide" }), waysOut(ways, { id: "a", type: "decide", cases: "x" }), waysOut(ways, { id: "a", type: "decide", cases: [{}, null, { port: "go" }] })]).toEqual([[], [], ["go"]]);
  expect(waysOut(["yes", "no"], rules)).toEqual(["yes", "no"]);
  expect(waysOut(undefined, rules)).toBeNull();
});
