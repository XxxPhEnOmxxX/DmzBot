import { describe, expect, it } from "vitest";
import type { Bot, Message, Task } from "@/state/store";
import { botState, mascotOf, STUDIO_BOT_STATES, stateWord, type BotLive } from "./bot-state";

const quiet: BotLive = { activity: "idle", turn: null, reply: false };
const task = (over: Partial<Task> = {}): Task => ({ threadId: "t1", title: "Conciliação", createdAt: 1, ...over });
const bot = (over: Partial<Bot> = {}): Bot => ({ id: "payables", name: "Conciliador", threadId: "t1", tasks: [task()], messages: [], unread: false, ...over } as Bot);
const failedRow = { id: "m1", role: "bot", kind: "activity", at: 1, tool: { name: "Turn failed", ok: false } } as unknown as Message;

describe("botState", () => {
  it.each([
    ["ready", bot(), {}],
    ["thinking", bot(), { activity: "thinking" }],
    ["thinking", bot({ busy: true }), { activity: "working", turn: "thinking" }],
    ["writing", bot({ busy: true }), { activity: "working", turn: "reply", reply: true }],
    ["working", bot({ busy: true }), { activity: "working", turn: "read" }],
    ["working", bot({ tasks: [task(), task({ threadId: "t2", busy: true })] }), {}],
    ["waiting-bot", bot({ waitingForTeammates: true }), { activity: "waiting" }],
    ["needs-you", bot({ activity: "waiting-on-you" }), {}],
    ["needs-you", bot({ busy: true }), { activity: "permission" }],
    ["needs-you", bot({ busy: true }), { activity: "waiting" }],
    ["done", bot(), { activity: "success" }],
    ["failed", bot(), { activity: "error" }],
    ["failed", bot({ messages: [failedRow] }), {}],
    ["paused", bot(), { held: "paused" }],
    ["assembling", bot(), { held: "assembling" }],
  ] as const)("is %s", (state, subject, live) => {
    expect(botState(subject, { ...quiet, ...live } as BotLive)).toBe(state);
  });

  it("puts the person first, then what is going on, then what went wrong", () => {
    const two = bot({ tasks: [task({ activity: "waiting-on-you" }), task({ threadId: "t2", busy: true })] });
    expect(botState(two, { ...quiet, activity: "error", turn: "reply", reply: true, held: "paused" })).toBe("needs-you");
    expect(botState(bot({ busy: true }), { ...quiet, activity: "error" })).toBe("working");
    expect(botState(bot(), { ...quiet, activity: "error", held: "paused" })).toBe("failed");
  });

  it("only says it is writing while there are words of a reply", () => {
    expect(botState(bot({ busy: true }), { ...quiet, activity: "working", turn: "reply", reply: false })).toBe("working");
    expect(botState(bot({ busy: true }), { ...quiet, activity: "working", turn: "read", reply: true })).toBe("working");
  });

  it("goes by what the server last said while the connection is down", () => {
    expect(botState(bot({ busy: true }), { ...quiet, activity: "offline" })).toBe("working");
    expect(botState(bot(), { ...quiet, activity: "offline" })).toBe("ready");
  });

  it("waiting for a free computer is not an error", () => {
    expect(botState(bot({ tasks: [task({ activity: "parked.computer" })] }), { ...quiet, activity: "error" })).toBe("ready");
    expect(botState(bot({ tasks: [task({ activity: "parked.computer" }), task({ threadId: "t2", activity: "dead" })] }), { ...quiet, activity: "error" })).toBe("failed");
  });

  it("a stop asked by the person is not an error", () => {
    expect(botState(bot(), { ...quiet, activity: "interrupted" })).toBe("ready");
  });
});

it("has a different word for each state", () => {
  expect(STUDIO_BOT_STATES).toHaveLength(10);
  expect(new Set(STUDIO_BOT_STATES.map(stateWord)).size).toBe(10);
});

it("gives the mascot the face of the states its own signals do not tell", () => {
  expect(mascotOf(bot(), "failed").bot.failed).toBe(true);
  for (const held of ["paused", "assembling"] as const) expect(mascotOf(bot(), held).state).toBe("sleeping");
  const ready = bot();
  expect(mascotOf(ready, "ready")).toEqual({ bot: ready, state: "idle" });
});
