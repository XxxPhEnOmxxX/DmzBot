import { describe, expect, it } from "vitest";

import { VisibleSet, type ThreadAudiences, type VisibilityBot } from "../bot-visibility.ts";
import { readAutomations, type AutomationsDeps } from "./automations.ts";

const bots: VisibilityBot[] = [
  { id: "a", threadId: "t-a", visibility: "everyone" },
  { id: "hr", threadId: "t-hr", visibility: { people: ["p_rui"] } },
];
const routine = (more: Record<string, unknown> = {}) => ({ id: "r1", name: "Close the month", botId: "a", prompt: "SECRET-PROMPT", enabled: true, createdBy: "p_rui", ...more });
const channel = (more: Record<string, unknown> = {}) => ({ id: "ch_1", name: "Orders", state: "on" as const, slots: [{ slot: "s", bots: ["a"] }], ...more });

function readAs(person: string, over: Partial<AutomationsDeps> = {}, manages = false, nodes = ["company", "unit:ops", "bot:a"]) {
  const audiences: ThreadAudiences = { of: () => undefined, person, ownerActive: () => true };
  const visible = new VisibleSet(bots, [], { kind: "member", person, org: true, ...(manages ? { manages: true as const } : {}) }, undefined, audiences);
  return readAutomations({ person, auth: {} as never, visible }, { routines: () => [], webhooks: () => [], appTriggers: () => [], channels: () => [], hasBot: (id) => bots.some((bot) => bot.id === id), ...over }, new Set(nodes));
}
const item = (family: string, name: string, state: string, id = "r1") => ({ id: `bot:a/${family}/${id}`, holder: "bot:a", family, name, state, meaning: "assigned", origin: { kind: "own" }, can: [] });

describe("the automations of a bot", () => {
  it("names one with its state to its author and, without its words, to who manages the bot", () => {
    const deps = { routines: () => [routine()] };
    for (const read of [readAs("p_rui", deps), readAs("p_lia", deps, true)]) {
      expect(read.items).toEqual([item("routine", "Close the month", "on")]);
      expect(JSON.stringify(read)).not.toContain("SECRET-PROMPT");
    }
  });

  it("leaves out one the reader has no sight of, and one of a bot out of their reading", () => {
    expect(readAs("p_lia", { routines: () => [routine()] }).items).toEqual([]);
    expect(readAs("p_lia", { routines: () => [routine({ botId: "hr", createdBy: "p_lia" })] }).items).toEqual([]);
  });

  it("does the same for webhooks and app events, and says a paused one", () => {
    const read = readAs("p_rui", { webhooks: () => [routine({ enabled: false })], appTriggers: () => [routine({ id: "t1", name: "New mail" })] });
    expect(read.items).toEqual([item("webhook", "Close the month", "paused"), item("app-event", "New mail", "on", "t1")]);
  });
});

describe("the event channels", () => {
  it("are nodes under their group or the company, and what they hand a bot is routed to it", () => {
    const read = readAs("p_rui", { channels: () => [channel(), channel({ id: "ch_2", name: "Repairs", state: "paused", unit: { id: "ops", name: "Ops" }, slots: [{ slot: "s", unit: "ops" }] })] });
    expect(read.nodes).toEqual([
      { id: "event-channel:ch_1", kind: "event-channel", name: "Orders", state: "on", can: [] },
      { id: "event-channel:ch_2", kind: "event-channel", name: "Repairs", state: "paused", can: [] },
    ]);
    expect(read.places).toEqual([{ node: "event-channel:ch_1", parent: "company" }, { node: "event-channel:ch_2", parent: "unit:ops" }]);
    expect(read.items).toEqual([
      { id: "bot:a/event-channel/ch_1", holder: "bot:a", family: "event-channel", name: "Orders", state: "on", meaning: "routed", origin: { kind: "inherited", from: "event-channel:ch_1" }, can: [] },
      { id: "unit:ops/event-channel/ch_2", holder: "unit:ops", family: "event-channel", name: "Repairs", state: "paused", meaning: "routed", origin: { kind: "inherited", from: "event-channel:ch_2" }, can: [] },
    ]);
  });

  it("is gone whole with a bot the reader doesn't see, and stays with one that was deleted", () => {
    const hidden = readAs("p_lia", { channels: () => [channel({ slots: [{ slot: "s", bots: ["a"] }, { slot: "z", bots: ["hr"] }] })] });
    expect(hidden).toEqual({ nodes: [], places: [], items: [], unavailable: [] });
    expect(readAs("p_lia", { channels: () => [channel({ slots: [{ slot: "s", bots: ["a", "gone"] }] })] }).items.map((one) => one.holder)).toEqual(["bot:a"]);
  });

  it("hands a bot of two steps one item", () => {
    expect(readAs("p_rui", { channels: () => [channel({ slots: [{ slot: "s", bots: ["a"] }, { slot: "z", bots: ["a"] }] })] }).items).toHaveLength(1);
  });

  it("are missing by name when they can't be read, and the routines stay", () => {
    const read = readAs("p_rui", { routines: () => [routine()], channels: () => { throw new Error("disk"); } });
    expect(read.unavailable).toEqual(["event-channel"]);
    expect(read.items).toHaveLength(1);
  });
});
