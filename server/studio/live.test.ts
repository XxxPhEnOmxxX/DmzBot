import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioLive, studioChanged } from "./live.ts";

const closes: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { for (const close of closes.splice(0)) close(); vi.useRealTimers(); });

function setup(bots: Record<string, unknown>[] = [{ id: "a", name: "Till", busy: false }]) {
  const announce = vi.fn();
  const live = createStudioLive({ announce, bots: () => bots as never });
  closes.push(live.close);
  /** How many times it was said since the last look, once the wait is over. */
  const said = () => { vi.advanceTimersByTime(50); const times = announce.mock.calls.length; announce.mockClear(); return times; };
  return { live, bots, announce, said };
}

describe("telling that the reading changed", () => {
  it("says several changes close together once, 50 ms after the first", () => {
    const { live, announce, said } = setup();
    live.changed();
    vi.advanceTimersByTime(30);
    live.changed();
    studioChanged();
    expect(announce).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(announce).toHaveBeenCalledTimes(1);
    announce.mockClear();
    expect(said()).toBe(0);
    live.changed();
    expect(said()).toBe(1);
  });

  it("hears the writes until it is closed", () => {
    const { live, said } = setup();
    studioChanged();
    expect(said()).toBe(1);
    live.close();
    studioChanged();
    expect(said()).toBe(0);
  });

  it("is quiet while a bot works, and not when what the reading shows of it changes", () => {
    const { live, bots, said } = setup();
    Object.assign(bots[0]!, { busy: true, updatedAt: 5, tasks: [{ threadId: "t" }], resumeCursors: { claude: "x" } });
    live.bot("a");
    expect(said()).toBe(0);
    for (const change of [{ name: "Counter" }, { unitId: "south" }, { hidden: true }, { access: { everyone: "chat", people: {} } }, { mcpServers: [] }, { connectorTools: {} }, { connectorScopes: { apps: {} } }, { composio: false }, { assignedSkills: ["x"] }, { cwd: "/work" }, { memoryEnabled: false }]) {
      Object.assign(bots[0]!, change);
      live.bot("a");
      expect(said(), JSON.stringify(change)).toBe(1);
      live.bot("a");
      expect(said()).toBe(0);
    }
  });

  it("says a bot that is new and one that is gone", () => {
    const { live, bots, said } = setup();
    bots.push({ id: "b", name: "Desk" });
    live.bot("b");
    expect(said()).toBe(1);
    bots.pop();
    live.bot("b");
    expect(said()).toBe(1);
  });

  it("says an automation made, renamed, paused or deleted, and not one that ran", () => {
    const { live, said } = setup();
    const routine = { id: "r", name: "Close", enabled: true, botId: "a", prompt: "x" };
    live.automation({ kind: "routine", routine });
    expect(said()).toBe(1);
    live.automation({ kind: "routine", routine: { ...routine, lastRunAt: 9 } });
    live.automation({ kind: "routine.run", run: { id: "run" } });
    live.automation({ kind: "webhook.attempt", attempt: {} });
    expect(said()).toBe(0);
    for (const changed of [{ ...routine, name: "Shut" }, { ...routine, name: "Shut", enabled: false }]) {
      live.automation({ kind: "routine", routine: changed });
      expect(said()).toBe(1);
    }
    live.automation({ kind: "webhook", webhook: { ...routine, id: "w" } });
    live.automation({ kind: "app-trigger", trigger: { ...routine, id: "t" } });
    expect(said()).toBe(1);
    for (const frame of [{ kind: "routine.deleted", routineId: "r" }, { kind: "webhook.deleted", webhookId: "w" }, { kind: "app-trigger.deleted", triggerId: "t" }]) {
      live.automation(frame);
      expect(said()).toBe(1);
    }
  });
});
