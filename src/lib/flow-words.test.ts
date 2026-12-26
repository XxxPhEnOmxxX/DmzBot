import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { channelCatalog } from "../../server/event-channels/catalog";
import type { FlowDocument } from "../../shared/event-channel";
import { setLocale } from "./i18n";
import { slotNames, stepName, stepSummary, wayText } from "./flow-words";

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
it("says who is in a slot by name, and that nobody is yet, never the slot", () => {
  const who = slotNames({ "north-team": { bots: ["b1", "b2"] }, "south-team": { unit: "sales" }, other: { bots: [] } }, (id) => ({ b1: "Pepper" })[id] ?? "A bot you don't see", (key) => `Department ${key}`);
  expect(who).toEqual({ "north-team": "Pepper and A bot you don't see", "south-team": "Department sales" });
  expect(stepSummary(catalog, step("call"), who)[0]!.value).toBe("north → Pepper and A bot you don't see, south → Department sales");
  expect(stepSummary(catalog, step("call"))[0]!.value).toBe("north → Nobody yet, south → Nobody yet");
  const two = { ...flow, nodes: [...flow.nodes, { ...step("call"), id: "again" }] };
  expect(stepName(catalog, two, step("call"), who)).toContain("Pepper");
});
it.each([["en", "Nobody yet", "Wake a bot: order"], ["pt-br", "Ninguém ainda", "Acordar um bot: order"]])("in %s, a step that wakes nobody yet says so, and is told apart by something else", (locale, nobody, name) => {
  setLocale(locale);
  try {
    const wake = { ...step("call"), by: undefined, to: [{ slot: "bot" }], fields: ["order"] }, two = { ...flow, nodes: [wake, { ...wake, id: "again" }] };
    expect(stepSummary(catalog, wake).map(({ value }) => value)).toEqual([nobody, "order"]);
    expect(stepSummary(catalog, wake, { bot: "Pepper" })[0]!.value).toBe("Pepper");
    expect(stepSummary(catalog, { id: "in", type: "source", mode: "poll", poll: { as: "reader" } }).map(({ value }) => value).join()).not.toContain("reader");
    expect(stepName(catalog, two, wake)).toBe(name);
  } finally { setLocale("en"); }
});
