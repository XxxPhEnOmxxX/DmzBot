import { describe, expect, it } from "vitest";
import { createRoomTurns } from "./room-turns.ts";

describe("a room member turn (server/host/room-turns.ts)", () => {
  it("acts for its run, for that generation, only while the run lasts", () => {
    const host = createRoomTurns();
    const run = { requestMessageId: "m1", cancelled: false } as never;
    const other = { requestMessageId: "m2", cancelled: false } as never;
    expect(host.roomRun("g1")).toBeUndefined();
    host.roomTurnStarted("g1", run);
    host.roomTurnStarted("g2", other);
    expect(host.roomRun("g1")).toBe(run);
    host.roomTurnEnded(run);
    expect(host.roomRun("g1")).toBeUndefined();
    expect(host.roomRun("g2")).toBe(other);
  });
});
