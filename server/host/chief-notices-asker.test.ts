// Who asked for work on another person's bot hears that it failed (2026-12-17-07): where, never why, and only when they
// read that conversation.
import { describe, expect, it, vi } from "vitest";

import { createChiefNotices } from "./chief-notices.ts";

const OWNER = "p_oliveoliveoliveoliveo", ASKER = "p_bobbobbobbobbobbobbobb";

function fixture(reads = true) {
  const bot = { id: "fox", name: "Fox", threadId: "fox-main", tasks: [] };
  const notified: Array<{ forPerson?: string; threadId: string; groupId?: string; title: string; body: string }> = [];
  const notices = createChiefNotices({
    store: {
      bots: [bot], bot: () => bot, tasks: () => [], taskByThread: () => undefined, createTask: () => undefined,
      groupByThread: () => ({ id: "hall", name: "Hall" }), appendMessage: () => undefined, messagesFor: () => [], activePath: () => [],
    } as never,
    notify: (notification) => { if (notification) notified.push(notification); }, threadBusy: () => false, botAtThreadCapacity: () => false,
    groupTurnActive: () => false, startTurn: vi.fn(async () => undefined), assignerOf: () => undefined,
    routing: { askedPerson: () => OWNER, personOf: () => OWNER, startedBy: () => undefined, open: () => {}, reads: () => reads },
  });
  const fail = (askedBy: string | null) => notices.reportIncident({ kind: "failed", bot: bot as never, threadId: "room", detail: "account owner@provider.test hit its limit", askedBy });
  return { notified, fail, copies: () => notified.filter((one) => one.forPerson) };
}

describe("the copy of a failure for who asked", () => {
  it("names the bot and the room, and not the cause", () => {
    const f = fixture();
    f.fail(ASKER);
    expect(f.copies()).toEqual([expect.objectContaining({ forPerson: ASKER, threadId: "room", groupId: "hall" })]);
    expect(JSON.stringify(f.copies())).not.toContain("provider.test");
  });

  it("is not sent to who already gets the notice, to nobody, or to someone who does not read the conversation", () => {
    for (const [reads, askedBy] of [[true, OWNER], [true, null], [false, ASKER]] as const) {
      const f = fixture(reads);
      f.fail(askedBy);
      expect(f.notified).toHaveLength(1);
      expect(f.copies()).toEqual([]);
    }
  });
});
