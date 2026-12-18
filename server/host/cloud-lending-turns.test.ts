import { describe, expect, it } from "vitest";
import { cloudHomeLendingRefusal } from "../cloud-lending.ts";
import { createCloudLendingTurns } from "./cloud-lending-turns.ts";

const OWNER = "p_owner";
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const own = { id: "m1", role: "user", sender: { id: OWNER } };

function records({ lines = [own] as Record<string, unknown>[], room = false, starter = undefined as string | undefined, openedBy = undefined as object | undefined,
  request = { messageId: "m1", generations: new Set(["g1"]) } as { messageId?: string; generations: Set<string>; origin?: unknown; automation?: string } } = {}) {
  const host = createCloudLendingTurns({
    store: {
      groupByThread: () => (room ? { threadId: "t1" } : undefined),
      messagesFor: () => lines,
      botByThread: () => ({ id: "b1" }),
      taskByThread: () => ({ threadId: "t1", ...(openedBy ? { openedBy } : {}) }),
    } as never,
    directRequest: () => request as never,
    threadStarter: () => starter,
    ownerPerson: (person) => person === OWNER,
    cardAnswerer: () => undefined,
    activeRoutineRun: () => null,
    ownerStartedRun: () => false,
    routineRunIsOwners: () => false,
  });
  return { host, verdict: () => cloudHomeLendingRefusal(host.cloudLendingTurn(turn)) };
}

const webhookPost = { id: "w1", role: "bot", webhookPost: true };

describe("a room member turn (server/host/cloud-lending-turns.ts)", () => {
  it("acts for the line its run answers, for that generation, only while the run lasts", () => {
    const { host, verdict } = records({ room: true, request: { generations: new Set() } });
    expect(verdict()).toBe("unproven");
    const run = { requestMessageId: "m1", cancelled: false } as never;
    host.roomTurnStarted("g1", run);
    expect(host.roomRun("g1")).toBe(run);
    expect(verdict()).toBeNull();
    host.roomTurnEnded(run);
    expect(host.roomRun("g1")).toBeUndefined();
    expect(verdict()).toBe("unproven");
  });
});

describe("what the records say about a turn (server/host/cloud-lending-turns.ts)", () => {
  const proven = { kind: "user" as const, request: "Tidy Downloads", person: OWNER, lends: true as const };
  const handedTurn = { messageId: undefined, generations: new Set(["g1"]), origin: proven };
  it("a thread an owner's turn opened passes the opened-by-a-bot gate; anyone else's opening still shuts it", () => {
    const opened = { botId: "b2", name: "Two", at: 1 };
    expect(records({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: { ...opened, forOwner: true } }).verdict()).toBeNull();
    expect(records({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: opened }).verdict()).toBe("someone-else");
  });
  it("a turn every gate allows is not refused", () => {
    expect(records().verdict()).toBeNull();
  });
  it("a webhook's post, a routine's line and a run's report count as someone else's", () => {
    for (const line of [webhookPost, { id: "x", role: "bot", automation: { routineId: "r1" } }, { id: "z", role: "bot", kind: "routine.run", routineRun: { routineId: "r1" } }]) {
      expect(records({ lines: [own, line] }).verdict()).toBe("someone-else");
    }
  });
  it("a conversation a bot opened is refused; one it didn't open is not", () => {
    expect(records({ openedBy: { botId: "b2", name: "CoS", kind: "work", at: 1 } }).verdict()).toBe("someone-else");
    expect(records().verdict()).toBeNull();
  });
  it("another person's line shuts it too", () => {
    expect(records({ lines: [own, { id: "m2", role: "user", sender: { id: "p_other", name: "Other" } }] }).verdict()).toBe("someone-else");
  });
});
