import { expect, it } from "vitest";

import { createUnconfirmedWords, sayingItWaits, WAITS_FOR_CONFIRMATION } from "./unconfirmed-words.ts";

it("holds for a messenger's turn, an outside event's and any line of work, and for no other", () => {
  const waits = createUnconfirmedWords({
    throughMessenger: (threadId, generation) => threadId === "chat" && generation === "far",
    eventTurn: (threadId) => threadId === "event",
    lineOf: ({ threadId, generation, roomHandoffId }) => (roomHandoffId === "from-item" ? { id: "l1", origin: "item" } : threadId !== "line" ? null : { id: null, origin: generation === "own" ? "person" : generation === "room" ? "room" : null }),
  });
  expect([["chat", "far"], ["chat", "web"], ["event", "g"], ["line", "unknown"], ["line", "own"], ["line", "room"]].map(([threadId, generation]) => waits({ threadId: threadId!, generation: generation! }))).toEqual([true, false, true, true, false, false]);
  expect(waits({ threadId: "room", generation: "g", roomHandoffId: "from-item" }), "handed on to a room").toBe(true);
});

it("tells the bot, only of what it created or changed", () => {
  const said = (waits: boolean, action: string, status = 201) => {
    let body: unknown;
    sayingItWaits<null>((_res, _status, sent) => { body = sent; }, waits, { operation: { action } })(null, status, { id: "a" });
    return body;
  };
  expect(said(true, "create")).toEqual({ id: "a", confirmationNote: WAITS_FOR_CONFIRMATION });
  expect(said(true, "update")).toHaveProperty("confirmationNote");
  for (const other of [said(false, "create"), said(true, "pause"), said(true, "create", 409)]) expect(other).toEqual({ id: "a" });
});
