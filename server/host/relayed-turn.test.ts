import { describe, expect, it, vi } from "vitest";

import { QUEUE_MAX_ITEMS } from "../admission.ts";
import { _queuedCount, cancelSteeredMessage, queueSteeredMessage } from "../steer-queue.ts";
import { relayedTurn } from "./relayed-turn.ts";

describe("a relayed line whose queue is full", () => {
  it("does not throw and says in the conversation that it could not carry on", () => {
    const appendMessage = vi.fn();
    const startTurn = vi.fn(async () => {});
    const relay = relayedTurn({ store: { appendMessage }, state: () => ({ threadBusy: true }), startTurn });
    const ids = Array.from({ length: QUEUE_MAX_ITEMS }, (_, i) => queueSteeredMessage("bot-relay", "thread-relay", `line ${i}`).id);
    try {
      relay("bot-relay", "thread-relay", "the answer", { botId: "ada", name: "Ada" }, { kind: "told", email: "bob@example.com", name: "Bob" });
      expect(_queuedCount("thread-relay")).toBe(QUEUE_MAX_ITEMS);
      expect(startTurn).not.toHaveBeenCalled();
      expect(appendMessage).toHaveBeenCalledExactlyOnceWith("thread-relay", expect.objectContaining({
        kind: "activity",
        tool: expect.objectContaining({ ok: false, name: expect.stringContaining(`its limit is ${QUEUE_MAX_ITEMS}`) }),
      }));
    } finally {
      for (const id of ids) cancelSteeredMessage("bot-relay", id);
    }
  });
});
