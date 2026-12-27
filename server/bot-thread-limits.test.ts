// A turn refused because its conversation is busy or its bot is at its parallel threads carries the key a client words it
// by, beside the English it always had and the code the callers that wait and retry read.
import { describe, expect, it } from "vitest";

import { botThreadLimitRefusal, takesPlace, turnBusyRefusal } from "./bot-thread-limits.ts";

const host = { memoryGate: false, totalBytes: 16 * 1024 ** 3 };

describe("turn refusals for a busy conversation or bot", () => {
  it("words the parallel threads limit with its number", () => {
    expect(botThreadLimitRefusal({ threads: { maxConcurrentPerBot: 5 } }, host)).toMatchObject({
      message: "this bot has reached its limit of 5 parallel threads — wait for one to finish",
      status: 409, code: "thread_limit", errorKey: "serverError.turn.threadLimit", errorParams: { limit: 5 },
    });
  });

  it("words a conversation already working, and a bot already working in a channel", () => {
    expect(turnBusyRefusal("thread")).toMatchObject({
      message: "this thread is already working — interrupt it first", status: 409, code: "thread_busy", errorKey: "serverError.turn.threadBusy",
    });
    expect(turnBusyRefusal("room")).toMatchObject({
      message: "the bot is already working in a channel — wait for it to finish", status: 409, code: "thread_busy", errorKey: "serverError.turn.roomBusy",
    });
  });
});

it("only work takes one of a bot's places; an answer in a conversation takes none", () => {
  expect(takesPlace("work")).toBe(true);
  expect(takesPlace("reply")).toBe(false);
});
