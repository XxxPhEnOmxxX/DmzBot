import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { withSteps } from "./slot-steps.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const wake = "eventChannel.nodes.wake", source = "eventChannel.nodes.source";
const stepsOf = (flow: FlowDocument, ...slots: string[]) => withSteps(flow, slots.map((slot) => ({ code: "slot-empty", slot }))).map(({ step }) => step);

it("says which step each slot is of, with the value it is for", () => {
  const flow = load("work-orders");
  expect(stepsOf(flow, "north-team", "south-team")).toEqual([{ label: wake, value: "north" }, { label: wake, value: "south" }]);
  flow.nodes.find(({ type }) => type === "wake")!.name = " Call the team ";
  expect(stepsOf(flow, "north-team")).toEqual([{ label: wake, name: "Call the team", value: "north" }]);
});

it("finds the step whose system is asked as a bot, and the one it wakes", () => {
  expect(stepsOf(load("poll-orders"), "reader", "planner")).toEqual([{ label: source }, { label: wake }]);
});

it("leaves as it is what is of no slot, or of one no step has", () => {
  const lacks = [{ code: "no-secret" as const }, { code: "slot-empty" as const, slot: "gone" }];
  expect(withSteps(load("work-orders"), lacks)).toEqual(lacks);
});
