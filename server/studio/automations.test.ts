import { describe, expect, it, vi } from "vitest";

import { VisibleSet, type ThreadAudiences, type VisibilityBot } from "../bot-visibility.ts";
import { readAutomations, type AutomationsDeps } from "./automations.ts";

const bots: VisibilityBot[] = [
  { id: "a", threadId: "t-a", visibility: "everyone" },
  { id: "hr", threadId: "t-hr", visibility: { people: ["p_rui"] } },
];
const routine = (more: Record<string, unknown> = {}) => ({ id: "r1", name: "Close the month", botId: "a", prompt: "SECRET-PROMPT", enabled: true, createdBy: "p_rui", ...more });

function readAs(person: string, over: Partial<AutomationsDeps> = {}, manages = false, nodes = ["company", "unit:ops", "bot:a"]) {
  const audiences: ThreadAudiences = { of: () => undefined, person, ownerActive: () => true };
  const visible = new VisibleSet(bots, [], { kind: "member", person, org: true, ...(manages ? { manages: true as const } : {}) }, undefined, audiences);
  return readAutomations({ person, auth: {} as never, visible }, { routines: () => [], webhooks: () => [], appTriggers: () => [], ...over }, new Set(nodes));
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

  it.each([["webhook", "webhooks"], ["app event", "appTriggers"]] as const)("leaves out a %s of a bot they see, when it is not theirs to see or posts to a room they don't", (_name, list) => {
    expect(readAs("p_lia", { [list]: () => [routine()] }).items).toEqual([]);
    expect(readAs("p_rui", { [list]: () => [routine({ groupId: "g-unseen" })] }).items).toEqual([]);
  });

  it("does the same for webhooks and app events, and says a paused one", () => {
    const read = readAs("p_rui", { webhooks: () => [routine({ enabled: false })], appTriggers: () => [routine({ id: "t1", name: "New mail" })] });
    expect(read.items).toEqual([item("webhook", "Close the month", "paused"), item("app-event", "New mail", "on", "t1")]);
  });

  it("are missing by name when they can't be read, and the others stay", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const read = readAs("p_rui", { routines: () => [routine()], webhooks: () => { throw new Error("disk"); } });
    expect(read.unavailable).toEqual(["webhook"]);
    expect(read.items).toHaveLength(1);
    vi.restoreAllMocks();
  });
});
