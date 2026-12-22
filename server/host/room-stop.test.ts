// What a person's Stop in a room ends (2026-12-17-03): the run going and their own work there, never what others wait for.
import { describe, expect, it } from "vitest";

import { createRoomStop, type RoomStopOperation, type RoomStopWork } from "./room-stop.ts";

const A = "p_aaaaaaaaaaaaaaaaaaaaaa";
const B = "p_bbbbbbbbbbbbbbbbbbbbbb";
const OWNERS = { a: A, b: B, nobody: null } as const;
type Owner = keyof typeof OWNERS;
const op = (extra: Partial<RoomStopOperation> = {}): RoomStopOperation => ({ threadId: "t", cancelled: false, ...extra });
const work = (id: string, status: RoomStopWork["status"], extra: Partial<RoomStopWork> = {}): RoomStopWork => ({ id, threadId: "t", status, ...extra });

function world(options: { operations?: RoomStopOperation[]; work?: RoomStopWork[]; owners?: Record<string, string | null>; shared?: boolean }) {
  return createRoomStop({
    shared: () => options.shared ?? true,
    operations: () => options.operations,
    work: () => options.work ?? [],
    workOwner: (id) => options.owners?.[id] ?? null,
    lines: () => [
      { id: "line-a", role: "user", kind: "text", sender: { id: A, name: "Person A" } },
      { id: "line-b", role: "user", kind: "text", sender: { id: B, name: "Person B" } },
    ],
  });
}

describe("who clicks, whose the waiting work is, whether the room runs", () => {
  // Person B clicks. Someone else's running work is refused before this (run-owner.ts), so B's or nobody's run is going.
  const cases: { waiting: Owner; running: boolean; manager: boolean; ends: boolean }[] = [
    { waiting: "a", running: true, manager: false, ends: false },
    { waiting: "a", running: false, manager: false, ends: false },
    { waiting: "a", running: true, manager: true, ends: true },
    { waiting: "a", running: false, manager: true, ends: true },
    { waiting: "b", running: true, manager: false, ends: true },
    { waiting: "b", running: false, manager: false, ends: true },
    { waiting: "nobody", running: true, manager: false, ends: true },
    { waiting: "nobody", running: false, manager: false, ends: true },
  ];
  it.each(cases)("waiting work of $waiting, running $running, manager $manager: ends $ends", ({ waiting, running, manager, ends }) => {
    const going = op({ requestMessageId: "line-b" }), behind = op({ workId: "w", startedFor: OWNERS[waiting] });
    const reach = world({
      operations: running ? [going, behind] : [],
      work: [work("w", running ? "running" : "waiting", { cards: ["card"] }), ...(running ? [work("turn", "source")] : [])],
      owners: { w: OWNERS[waiting], turn: B },
    }).reach("g", "t", { person: B, admin: manager });
    expect(reach?.work("w") ?? true).toBe(ends);
    if (running) {
      expect(reach?.run(behind) ?? true).toBe(ends);
      expect(reach?.run(going) ?? true).toBe(true);
      expect(reach?.work("turn") ?? true).toBe(true);
    }
    expect([...reach?.keptCards ?? []]).toEqual(ends ? [] : ["card"]);
  });
});

describe("the run going", () => {
  it("always ends, with its turn, even when its records name somebody else", () => {
    const going = op({ workId: "w", startedFor: A });
    const reach = world({ operations: [going], work: [work("w", "running")], owners: { w: A } }).reach("g", "t", { person: B, admin: false })!;
    expect([reach.run(going), reach.work("w")]).toEqual([true, true]);
  });

  it("is the first one still live in that conversation", () => {
    const over = op({ cancelled: true, startedFor: B }), elsewhere = op({ threadId: "other", startedFor: B });
    const going = op({ startedFor: B }), goal = op({ goalRun: {}, personStarted: true, openingMessageId: "line-a" }), chat = op({ requestMessageId: "line-a" });
    const reach = world({ operations: [over, elsewhere, going, goal, chat] }).reach("g", "t", { person: B, admin: false })!;
    expect([going, goal, chat].map(reach.run)).toEqual([true, false, false]);
  });
});

it("ends everything in a room one person alone reads", () => {
  expect(world({ shared: false, work: [work("w", "waiting")], owners: { w: A } }).reach("g", "t", { person: B, admin: false })).toBeUndefined();
});
