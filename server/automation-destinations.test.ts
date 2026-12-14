import { describe, expect, it } from "vitest";

import { createAutomationDestinations, type AutomationDestinationDeps } from "./automation-destinations.ts";
import { CLOUD_OUTSIDE_KEY } from "./cloud-sharing.ts";
import type { Routine } from "./routines.ts";

function world(writer: string, cloud = true, earlier: ReturnType<AutomationDestinationDeps["runs"]> = []) {
  const tasks = new Map([["person-chat", { threadId: "person-chat", title: "Person" }], ["hook-chat", { threadId: "hook-chat", title: "Hook · Results" }]]);
  const opened: Array<[string, string]> = [];
  let made = 0;
  const store = {
    bot: () => ({ id: "bot" }),
    createTask: (_botId: string, title: string, ...rest: unknown[]) => { const task = { threadId: `made-${++made}`, title }; tasks.set(task.threadId, task); (rest[6] as ((made: { threadId: string }) => void) | undefined)?.(task); return task; },
    messagesFor: () => [],
    taskByThread: (_botId: string, threadId: string) => tasks.get(threadId),
  } as unknown as AutomationDestinationDeps["store"];
  const destinations = createAutomationDestinations({ store, mainThread: () => "main", runs: () => earlier,
    cloud: cloud ? { owner: "owner", opener: () => writer, reportFromOthers: () => false, opened: (threadId, person) => { opened.push([threadId, person]); } } : null });
  return { destinations, opened, tasks };
}
const routine = { id: "r", name: "Daily", botId: "bot", resultsThreadId: "person-chat" } as Routine;

describe("personal routine report destinations", () => {
  const automatic = { ...routine, resultsThreadId: undefined };
  it("finds this bot and routine’s last posted report across quiet and unrelated runs", () => {
    const report = { state: "posted" as const, threadId: "person-chat", messageId: "message" };
    const { destinations } = world("owner", false, [
      { routineId: "r", botId: "bot", report: { state: "quiet" } },
      { routineId: "other", botId: "bot", report: { ...report, threadId: "wrong" } },
      { routineId: "r", botId: "other", report: { ...report, threadId: "wrong" } },
      { routineId: "r", botId: "bot", report },
    ]);
    expect(destinations.routine(automatic, false)).toEqual({ threadId: "person-chat", previous: true });
  });

  it("uses a saved choice first and falls back when the last thread is closed or missing", () => {
    const { destinations, tasks } = world("owner", false);
    const remembered = { ...automatic, lastReportedThreadId: "person-chat" };
    expect(destinations.routine({ ...remembered, resultsThreadId: "hook-chat" }, false)).toEqual({ threadId: "hook-chat" });
    Object.assign(tasks.get("person-chat")!, { closedBy: {} });
    expect(destinations.routine(remembered, false)).toEqual({ threadId: "main", main: true });
    tasks.delete("person-chat");
    expect(destinations.routine(remembered, false)).toEqual({ threadId: "main", main: true });
    expect(destinations.routine(automatic, false)).toEqual({ threadId: "main", main: true });
  });
});

describe("where an automation reports on a Cloud", () => {
  it("keeps the chat a person's routine chose", () => {
    expect(world("p_someone").destinations.routine(routine, false)).toEqual({ threadId: "person-chat" });
  });

  it("gives a routine outside work wrote a chat of its own, whatever chat it names", () => {
    const w = world(CLOUD_OUTSIDE_KEY);
    expect(w.destinations.routine(routine, false)).toEqual({ threadId: "made-1" });
    expect(w.opened).toEqual([["made-1", CLOUD_OUTSIDE_KEY]]);
  });

  it("gives an event a chat of its own", () => {
    expect(world("owner").destinations.event({ webhookId: "w", webhookName: "Hook", botId: "bot" })).toBe("made-1");
  });
});

describe("where an automation reports on a server", () => {
  const event = { webhookId: "w", webhookName: "Hook", botId: "bot" };
  function server(mine: string[], main: string | undefined, earlier: ReturnType<AutomationDestinationDeps["runs"]> = []) {
    const tasks = new Map(["person-chat", "hook-chat", "main"].map((threadId) => [threadId, { threadId, title: threadId === "hook-chat" ? "Hook · Results" : "Chat" }]));
    let made = 0;
    const store = { bot: () => ({ id: "bot" }), messagesFor: () => [], taskByThread: (_botId: string, threadId: string) => tasks.get(threadId),
      createTask: (_botId: string, title: string) => { const task = { threadId: `made-${++made}`, title }; tasks.set(task.threadId, task); return task; } } as unknown as AutomationDestinationDeps["store"];
    return createAutomationDestinations({ store, mainThread: () => main, runs: () => earlier, cloud: null, ownersChat: (_botId, threadId) => mine.includes(threadId) });
  }

  it("keeps the chat the routine chose while it is the owner's, and leaves it for their main one when it is someone else's", () => {
    expect(server(["person-chat", "main"], "main").routine(routine, false)).toEqual({ threadId: "person-chat" });
    expect(server(["main"], "main").routine(routine, false)).toEqual({ threadId: "main", main: true });
    expect([server(["main"], "main").isAvailable("bot", "person-chat"), server(["person-chat"], "main").isAvailable("bot", "person-chat")]).toEqual([false, true]);
  });

  it("opens the owner one when they have none with the bot yet", () => {
    expect(server([], undefined).routine(routine, false)).toEqual({ threadId: "made-1" });
  });

  it("takes an event off the chat of whoever owned the bot before", () => {
    const earlier = [{ routineId: "w", webhookId: "w", botId: "bot", resultsThreadId: "hook-chat" }];
    expect(server(["hook-chat"], "main", earlier).event(event)).toBe("hook-chat");
    expect(server(["main"], "main", earlier).event(event)).toBe("made-1");
  });
});

describe("where a routine made in someone's private chat reports on a server", () => {
  const ana = "p_ana", diego = "p_diego";
  const made = { ...routine, resultsThreadId: undefined, sourceThreadId: "ana-chat" } as unknown as Routine;
  /** The bot is Diego's; `people` is whose each conversation with it is. */
  function server(people: Record<string, string>) {
    const tasks = new Map(Object.keys(people).map((threadId) => [threadId, { threadId, title: "Chat" }]));
    const opened: string[][] = [];
    const store = { bot: () => ({ id: "bot" }), messagesFor: () => [], taskByThread: (_botId: string, threadId: string) => tasks.get(threadId),
      createTask: (...args: unknown[]) => { const task = { threadId: "made", title: String(args[1]) }; tasks.set("made", task); (args[8] as ((task: unknown) => void) | undefined)?.(task); return task; } } as unknown as AutomationDestinationDeps["store"];
    const home = (one?: Routine) => (one?.sourceThreadId ? ana : null);
    return { opened, ...createAutomationDestinations({ store, mainThread: () => "main", runs: () => [], cloud: null,
      ownersChat: (_botId, threadId, one) => people[threadId] === (home(one) ?? diego),
      homes: { home, opened: (threadId, person) => { opened.push([threadId, person]); } } }) };
  }

  it("goes to the chat it was made in, never the bot's owner's", () => {
    expect(server({ main: diego, "ana-chat": ana }).routine(made, false)).toEqual({ threadId: "ana-chat" });
    expect(server({ main: diego, "ana-chat": ana }).routine(made, true)).toEqual({ threadId: "ana-chat" });
    const ownersNow = { ...made, resultsThreadId: "main", lastReportedThreadId: "main" } as Routine;
    expect(server({ main: diego, "ana-chat": ana }).routine(ownersNow, false)).toEqual({ threadId: "ana-chat" });
  });

  it("keeps another chat of theirs they chose, and opens one recorded as theirs when none is left", () => {
    const people = { main: diego, "ana-chat": ana, "ana-other": ana };
    expect(server(people).routine({ ...made, resultsThreadId: "ana-other" } as Routine, false)).toEqual({ threadId: "ana-other" });
    const alone = server({ main: diego });
    expect(alone.routine(made, false)).toEqual({ threadId: "made" });
    expect(alone.opened).toEqual([["made", ana]]);
    expect([server(people).isAvailable("bot", "ana-other", made), server(people).isAvailable("bot", "main", made), server(people).isAvailable("bot", "ana-other")]).toEqual([true, false, false]);
  });

  it("goes to the main chat when the bot is theirs", () => {
    expect(server({ main: ana, "ana-chat": ana }).routine(made, false)).toEqual({ threadId: "main", main: true });
  });
});

describe("where an outside event reports on a desktop or self-hosted home", () => {
  const event = { webhookId: "w", webhookName: "Hook", botId: "bot" };

  it("opens a chat of its own instead of piling into the main chat", () => {
    const w = world("owner", false);
    expect(w.destinations.event(event)).toBe("made-1");
    expect(w.tasks.get("made-1")).toMatchObject({ title: "Hook · Results" });
  });

  it("keeps using that chat for the webhook's later runs", () => {
    const w = world("owner", false, [{ routineId: "w", webhookId: "w", botId: "bot", resultsThreadId: "hook-chat" }]);
    expect(w.destinations.event(event)).toBe("hook-chat");
  });

  it("moves off a person's chat that an older run reported into", () => {
    const w = world("owner", false, [{ routineId: "w", webhookId: "w", botId: "bot", resultsThreadId: "person-chat" }]);
    expect(w.destinations.event(event)).toBe("made-1");
  });
});
