import { describe, expect, it } from "vitest";
import { createCloudLendingTurns } from "./cloud-lending-turns.ts";

const OWNER = "p_owner";
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const own = { id: "m1", role: "user", sender: { id: OWNER } };

function lending({ lines = [own] as Record<string, unknown>[], room = false, starter = undefined as string | undefined, openedBy = undefined as object | undefined,
  request = { messageId: "m1", generations: new Set(["g1"]) } as { messageId?: string; generations: Set<string>; origin?: unknown; automation?: string; checkBack?: { id: string; ownerLine: string } } } = {}) {
  let opened = openedBy;
  const host = createCloudLendingTurns({
    store: {
      groupByThread: () => (room ? { threadId: "t1" } : undefined),
      messagesFor: () => lines,
      botByThread: () => ({ id: "b1" }),
      taskByThread: () => ({ threadId: "t1", ...(opened ? { openedBy: opened } : {}) }),
      setTaskOpenedBy: (_botId: string, _threadId: string, next: object) => { opened = next; return null; },
    } as never,
    directRequest: () => request as never,
    threadStarter: () => starter,
    ownerPerson: (person) => person === OWNER,
    cardAnswerer: () => undefined,
    activeRoutineRun: () => null,
    ownerStartedRun: () => false,
    routineRunIsOwners: () => false,
  });
  if (room) host.roomTurnStarted("g1", { requestMessageId: "m1", cancelled: false } as never);
  return { host, opened: () => opened };
}

const webhookPost = { id: "w1", role: "bot", webhookPost: true };

describe("handing the lent computer on (server/host/cloud-lending-turns.ts)", () => {
  const proven = { kind: "user" as const, request: "Tidy Downloads", person: OWNER, lends: true as const };
  const handedTurn = { messageId: undefined, generations: new Set(["g1"]), origin: proven };
  it("a thread a turn like that opened passes the opened-by-a-bot gate; anyone else's opening still shuts it", () => {
    const opened = { botId: "b2", name: "Two", at: 1 };
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: { ...opened, forOwner: true } }).host.cloudLendingRefusal(turn)).toBeNull();
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: opened }).host.cloudLendingRefusal(turn)).toBe("someone-else");
  });
  it("what a hand-off gets stops at the computer: the owner's phones take the owner's own conversation", () => {
    const openedBy = { botId: "b2", name: "Two", at: 1, forOwner: true };
    const handed = lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy }).host;
    expect(handed.cloudLendingRefusal(turn)).toBeNull();
    expect(handed.cloudOwnTurnRefusal(turn)).toBe("unproven");
    expect(lending().host.cloudOwnTurnRefusal(turn)).toBeNull();
  });
  it("a hand-in from a turn that couldn't hand it on clears the record for good, and an unproven thread stays unproven", () => {
    const openedBy = { botId: "b2", name: "Two", at: 1, forOwner: true };
    const world = lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy });
    world.host.handedInUnproven("t1");
    expect(world.opened()).toEqual({ botId: "b2", name: "Two", at: 1 });
    expect(world.host.cloudLendingRefusal(turn)).toBe("someone-else");
    const none = lending({ openedBy: { botId: "b2", name: "Two", at: 1 } });
    none.host.handedInUnproven("t1");
    expect(none.opened()).toEqual({ botId: "b2", name: "Two", at: 1 });
  });
});

describe("which lines shut the lent computer (server/host/cloud-lending-turns.ts)", () => {
  it("a turn every gate allows is not refused", () => {
    expect(lending().host.cloudLendingRefusal(turn)).toBeNull();
  });
  it("a webhook's post, a routine's line and a run's report count as someone else's", () => {
    for (const line of [webhookPost, { id: "x", role: "bot", automation: { routineId: "r1" } }, { id: "z", role: "bot", kind: "routine.run", routineRun: { routineId: "r1" } }]) {
      expect(lending({ lines: [own, line] }).host.cloudLendingRefusal(turn)).toBe("someone-else");
    }
  });
  it("a conversation a bot opened is refused; one it didn't open is not", () => {
    expect(lending({ openedBy: { botId: "b2", name: "CoS", kind: "work", at: 1 } }).host.cloudLendingRefusal(turn)).toBe("someone-else");
    expect(lending().host.cloudLendingRefusal(turn)).toBeNull();
  });
  it("another person's line shuts it too", () => {
    expect(lending({ lines: [own, { id: "m2", role: "user", sender: { id: "p_other", name: "Other" } }] }).host.cloudLendingRefusal(turn)).toBe("someone-else");
  });
});
