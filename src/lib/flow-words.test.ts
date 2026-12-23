import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { channelCatalog } from "../../server/event-channels/catalog";
import type { FlowDocument } from "../../shared/event-channel";
import { stepName, stepSummary, wayText } from "./flow-words";

const flow = JSON.parse(readFileSync(new URL("../../server/testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const catalog = channelCatalog(), step = (id: string) => flow.nodes.find((node) => node.id === id)!;

it("names a step by its type, and by what sets it apart when there are two", () => {
  expect(stepName(catalog, flow, step("rules"))).toBe("Decide");
  expect(stepName(catalog, flow, step("close"))).not.toBe(stepName(catalog, flow, step("mute")));
});
it("prefers the name a person gave it", () => {
  expect(stepName(catalog, flow, { ...step("close"), name: "Fechar a ordem" })).toBe("Fechar a ordem");
});
it("sums up its required options in words, never as code", () => {
  expect(stepSummary(catalog, step("order"))[0]!.value).toBe("order");
  expect(stepSummary(catalog, step("gather"))[0]!.value).toMatch(/^4 s/);
  expect(stepSummary(catalog, step("in")).map(({ value }) => value).join()).not.toMatch(/webhook|object/);
});
it("says a rule's way out by the rule, and a fixed one by its label", () => {
  expect(wayText(catalog, step("rules"), "done")).toBe("status is one of closed, canceled");
  expect(wayText(catalog, step("rules"), "taken")).toBe("assignee is filled in");
});
it("does not fail on a step half written or of a type this page does not know", () => {
  expect(stepSummary(catalog, { id: "x", type: "decide" })).toEqual([]);
  expect(stepName(catalog, flow, { id: "x", type: "later" })).toBe("later");
  expect(wayText(catalog, { id: "x", type: "decide", cases: [{ port: "a" }] }, "a")).toBe("a");
});
