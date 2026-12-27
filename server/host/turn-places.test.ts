import { describe, expect, it, vi } from "vitest";

import { createTurnPlaces, type TurnPlacesDeps } from "./turn-places.ts";
import { onWorkWaiting } from "../waiting-order.ts";

type Thread = { threadId: string; createdAt: number; busy?: boolean; archivedAt?: number; openedBy?: object; routineRunId?: string };
const thread = (threadId: string, more: Partial<Thread> = {}): Thread => ({ threadId, createdAt: 1, ...more });

function places(tasks: Thread[], more: Partial<TurnPlacesDeps<Thread>> = {}) {
  return createTurnPlaces<Thread>({ tasks: () => tasks, claimed: new Set(), laneOwned: () => false, ownersChat: () => true, mainThread: () => "main",
    personOf: () => null, limit: () => 20, ...more });
}

const working = (count: number) => Array.from({ length: count }, (_, i) => thread(`work-${i}`, { busy: true }));

describe("which turns take one of a bot's places", () => {
  it("starts the person's main chat with twenty pieces of work running, and holds the twenty-first", () => {
    const bot = places([thread("main"), ...working(20), thread("next")]);
    expect(bot.full("bot", "main")).toBe(false);
    expect(bot.full("bot", "next")).toBe(true);
    expect(bot.full("bot")).toBe(true);
    expect(places([thread("main"), ...working(19), thread("next")]).full("bot", "next")).toBe(false);
  });

  it("gives a running main chat no place, so an answer never holds work back", () => {
    const bot = places([thread("main", { busy: true }), ...working(19)]);
    expect(bot.placeOf("bot", "main")).toBe("reply");
    expect(bot.full("bot", "next")).toBe(false);
  });

  it("names the work that has the places, never the main chat, a burst's lane or what is idle", () => {
    const tasks = [thread("main", { busy: true }), thread("work", { busy: true }), thread("claimed"), thread("lane", { busy: true }), thread("idle")];
    const bot = places(tasks, { claimed: new Set(["claimed"]), laneOwned: (id) => id === "lane" });
    expect(bot.holding("bot").map((task) => task.threadId)).toEqual(["work", "claimed"]);
  });

  it("starts any turn that answers a conversation, and does not count it while it runs", () => {
    const tasks = [...working(20), thread("answer", { busy: true })];
    const bot = places(tasks, { answers: (threadId) => threadId.startsWith("answer") });
    expect(bot.full("bot", "answer-2")).toBe(false);
    expect(places([...working(19), thread("answer", { busy: true })], { answers: (id) => id === "answer" }).full("bot", "next")).toBe(false);
  });

  it("gives each person of a shared bot their own main chat, and nothing more", () => {
    const tasks = [thread("main"), ...working(20),
      thread("ana-side", { createdAt: 5 }), thread("ana-first", { createdAt: 2 }), thread("ana-opened", { createdAt: 1, openedBy: {} }), thread("ana-run", { createdAt: 1, routineRunId: "r" })];
    const bot = places(tasks, { ownersChat: (_bot, id) => id === "main", personOf: (id) => id.startsWith("ana") ? "ana" : null });
    expect(bot.placeOf("bot", "ana-first")).toBe("reply");
    for (const id of ["ana-side", "ana-opened", "ana-run", "work-1"]) expect(bot.placeOf("bot", id), id).toBe("work");
  });

  it("counts a turn still being set up, and leaves a burst's own lane out", () => {
    const tasks = [...working(18), thread("claimed"), thread("lane", { busy: true })];
    const bot = places(tasks, { claimed: new Set(["claimed"]), laneOwned: (id) => id === "lane", limit: () => 19 });
    expect(bot.full("bot", "next")).toBe(true);
    expect(bot.full("bot", "lane")).toBe(false);
    expect(places(tasks, { claimed: new Set(["claimed"]), laneOwned: (id) => id === "lane" }).full("bot", "next")).toBe(false);
  });

  it("tells once that the twenty-first piece of work waits, and holds a teammate's request even in the main chat", () => {
    const heard = vi.fn(), off = onWorkWaiting(heard), bot = places([thread("main"), ...working(20), thread("next")]);
    try {
      for (let pass = 0; pass < 3; pass++) expect(bot.waits("bot", "next", { messageId: "place-next" })).toBe(true);
      expect(bot.waits("bot", "main", { messageId: "place-main" })).toBe(false);
      expect(heard.mock.calls).toEqual([[{ thread: "next", line: null }]]);
      expect(bot.waits("bot", "main", { messageId: "place-asked", peerAsk: {} })).toBe(true);
    } finally { off(); }
  });
});
