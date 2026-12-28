// What may be told of a work that goes up to the resource bot (2026-12-27-81, P8).
import { expect, it } from "vitest";

import type { Demand } from "../../shared/demands.ts";
import { seenValues } from "../work-lines/key-guard.ts";
import { createDemandRaises, type DemandRaisesDeps } from "./demand-raises.ts";

const make = (more: Partial<DemandRaisesDeps> = {}, threads = ["t-1"]) => createDemandRaises({
  bot: (id) => ({ kiwi: { name: "Kiwi", unitId: "u-1", soul: "The office is at 555-0100-22." }, own: { name: "Own", unitId: "u-1", defaultBot: true }, loose: { name: "Loose" }, helper: { name: "Helper", unitId: "u-1" } })[id],
  resourceOf: () => ({ bot: "helper", person: "p_bea" }), lineFor: (bot, person) => `line-${bot}-${person}`,
  seen: () => seenValues(["write to rui@example.com or 555-0100-22"], ["ORDER-77"]), readOutside: () => false, language: () => undefined, ...more,
}, () => threads);
const demand = (need: string) => ({ id: "d1", owner: "kiwi", need }) as Demand;

it("goes from a bot of a group to its resource bot, never from a personal bot, one of no group or that bot itself", () => {
  expect(make().resourceOf("kiwi")).toEqual({ bot: "helper", person: "p_bea", line: "line-helper-p_bea" });
  for (const id of ["own", "loose", "helper", "gone"]) expect(make().resourceOf(id), id).toBeNull();
  expect(make({ resourceOf: () => null }).resourceOf("kiwi")).toBeNull();
  expect(make({ lineFor: () => null }).resourceOf("kiwi")).toBeNull();
});

it("tells what is missing unless it repeats the key or what only that conversation had", () => {
  expect(make().need(demand("the new price"))).toEqual({ text: "the new price", outside: false });
  for (const text of ["the price for ORDER-77", "ask rui@example.com"]) expect(make().need(demand(text)), text).toBeNull();
  expect(make().need(demand("call 555-0100-22")), "the bot's own instructions have it").not.toBeNull();
  expect(make({ seen: () => null }).need(demand("the new price")), "a conversation that cannot be read").toBeNull();
  expect(make({}, []).need(demand("the new price"))).toBeNull();
  expect(make({ readOutside: () => true }).need(demand("the new price"))).toEqual({ text: "the new price", outside: true });
});

it("is titled with the bot, why and the kind of work, in the person's language", () => {
  const of = { bot: "kiwi", person: "p_bea", label: "Order" };
  expect(make().title({ ...of, cause: "failure" })).toBe("Kiwi needs help: its work failed (Order)");
  expect(new Set((["failure", "no-answer", "authorization", "limit"] as const).map((cause) => make().title({ ...of, cause }))).size).toBe(4);
  expect(make().title({ ...of, cause: "access", label: "" })).toBe("Kiwi needs help: its work stopped");
});
