import { describe, expect, it } from "vitest";

import { workflowSchema, type Workflow } from "../../shared/skill-burger/format.ts";
import { blockedSteps, createBurgerBot, notRunWarning, type BurgerBot } from "./limits.ts";

const flow = (...steps: unknown[]): Workflow => workflowSchema.parse({ version: 1, summary: "Send it", args: {}, steps });
const bot = (over: Partial<BurgerBot> = {}, limits: Partial<BurgerBot["limits"]> = {}): BurgerBot => ({
  name: "Ana", approval: "full", browser: true, ...over, limits: { off: [], scope: undefined, computer: true, ...limits },
});

const hand = { id: "hand", label: "Ask Kiwi", kind: "delegate", tasks: [{ bot: { name: "Kiwi" }, message: "Check it" }] };
const click = { id: "click", label: "Click Save", kind: "computer", on: "cloud", actions: [{ tool: "click", point: { x: 1, y: 1 }, screen: { width: 10, height: 10 } }] };
const vm = { id: "vm", label: "Count files", kind: "shell", run: "ls", where: "vm" };
const page = { id: "page", label: "Open the page", kind: "browser", action: "open", url: "https://example.org" };
const vmPage = { ...page, id: "vmpage", label: "Open it there", where: "vm" };
const plain = { id: "plain", label: "List files", kind: "shell", run: "ls" };

describe("the steps a bot cannot run", () => {
  it("names none for a bot with everything", async () => {
    expect(await blockedSteps(flow(hand, click, vm, page, vmPage, plain), bot())).toEqual([]);
  });

  it("names the hand-off when work between bots is off", async () => {
    expect(await blockedSteps(flow(plain, hand), bot({}, { off: ["teamwork"] }))).toEqual([{ step: "Ask Kiwi", needs: ["teamwork"] }]);
  });

  it("names the hand-off when the bot's selection of tools leaves it out", async () => {
    expect(await blockedSteps(flow(hand), bot({}, { scope: ["mcp__agents__memory_update"] }))).toEqual([{ step: "Ask Kiwi", needs: ["teamwork"] }]);
  });

  it("names every computer step of a bot with no computer", async () => {
    expect(await blockedSteps(flow(click, vm, vmPage, plain), bot({}, { computer: false }))).toEqual([
      { step: "Click Save", needs: ["computer"] }, { step: "Count files", needs: ["computer"] }, { step: "Open it there", needs: ["computer"] },
    ]);
  });

  it("names a cloud computer step when the approval level stops to ask, and no command there", async () => {
    expect(await blockedSteps(flow(click, vm), bot({ approval: "edits" }))).toEqual([{ step: "Click Save", needs: ["approval"] }]);
  });

  it("asks no approval level of a step on the person's own computer, which the bot does itself", async () => {
    const mine = { id: "mine", label: "Open Notes", kind: "computer", on: "yourComputer", actions: [{ tool: "launch_app", app: { name: "Notes" } }] };
    expect(await blockedSteps(flow(mine), bot({ approval: "ask" }, { computer: false }))).toEqual([]);
  });

  it("names a page step of a bot without a browser", async () => {
    expect(await blockedSteps(flow(page), bot({ browser: false }))).toEqual([{ step: "Open the page", needs: ["browser"] }]);
  });

  it("says what is missing only when asked to, and nothing when nothing is", async () => {
    const without = bot({}, { off: ["teamwork"] });
    expect(await notRunWarning(flow(hand), without, true)).toEqual({ bot: "Ana", steps: [{ step: "Ask Kiwi", needs: ["teamwork"] }] });
    expect(await notRunWarning(flow(hand), without, false)).toEqual({ bot: "Ana", steps: [{ step: "Ask Kiwi" }] });
    expect(await notRunWarning(flow(plain), without, true)).toBeUndefined();
  });
});

describe("the bot a burger is checked against", () => {
  const find = createBurgerBot({
    bot: (id) => (id === "ana" ? { name: "Ana", threadId: "main" } : undefined),
    limits: () => ({ off: [], scope: undefined, computer: true }),
    approval: (bot, _peer, threadId = bot.threadId) => (threadId === "fenced" ? "ask" : "full"),
    browser: () => true,
  });

  it("is judged by the approval level of the conversation the burger is saved in, not of the bot's main one", async () => {
    expect(await blockedSteps(flow(click), find("ana", "fenced")!)).toEqual([{ step: "Click Save", needs: ["approval"] }]);
    expect(await blockedSteps(flow(click), find("ana", "other")!)).toEqual([]);
  });

  it("falls back to the main conversation when the save names none, and is nobody for a bot that is gone", () => {
    expect(find("ana", "")).toMatchObject({ name: "Ana", approval: "full", browser: true });
    expect(find("gone", "main")).toBeUndefined();
  });
});
