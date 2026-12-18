// Whose a room's running work is when it is a goal or handed on (2026-12-16-07): read from the run that is going, never
// from one waiting behind it.
import { describe, expect, it } from "vitest";

import { createRunOwners, runningRoomRun, type RunOwnersDeps } from "./run-owner.ts";

const PRIYA = "p_priyapriyapriyapriyapr";
const TOM = "p_tomtomtomtomtomtomtomt";
const run = (extra: object) => ({ threadId: "t", cancelled: false, ...extra });
const goal = { goalRun: {}, openingMessageId: "g1" };

describe("the run going in a room", () => {
  it("is whoever handed it on, or whoever the chain it belongs to started with", () => {
    expect(runningRoomRun([run({ handedFor: { person: PRIYA } })], "t")).toEqual({ person: PRIYA });
    expect(runningRoomRun([run({ startedFor: TOM })], "t")).toEqual({ person: TOM });
  });

  it("is a person's goal by the line that set it, and nobody's when no person set it", () => {
    expect(runningRoomRun([run({ ...goal, personStarted: true })], "t")).toEqual({ messageId: "g1" });
    expect(runningRoomRun([run({ ...goal, personStarted: false })], "t")).toBeUndefined();
  });

  it("is not changed by work waiting behind it, or by a run that is over or elsewhere", () => {
    const handed = run({ handedFor: { person: TOM } });
    expect(runningRoomRun([run({ ...goal, personStarted: true }), handed], "t")).toEqual({ messageId: "g1" });
    expect(runningRoomRun([run({ requestMessageId: "c1" }), handed], "t")).toBeUndefined();
    expect(runningRoomRun([run({ cancelled: true }), { ...run({ handedFor: { person: PRIYA } }), threadId: "other" }, handed], "t")).toEqual({ person: TOM });
    expect(runningRoomRun(undefined, "t")).toBeUndefined();
  });
});

describe("who decides about it", () => {
  const owners = (running: ReturnType<RunOwnersDeps["roomRunning"] & {}>) => createRunOwners({
    shared: () => true, directRequest: () => undefined, roomRequestMessageId: () => undefined, roomRunning: () => running, isRoom: () => true,
    messages: () => [{ id: "g1", role: "user", kind: "text", sender: { name: "Priya", id: PRIYA } }],
    personName: (person) => (person === TOM ? "Tom" : undefined), language: () => undefined,
  });

  it("is that person or a manager, by their name", () => {
    expect(owners({ person: TOM }).stopRefusal("t", { person: PRIYA, admin: false })).toBe("Only Tom or an admin can stop this.");
    expect(owners({ person: TOM }).stopRefusal("t", { person: TOM, admin: false })).toBeNull();
    expect(owners({ messageId: "g1" }).stopRefusal("t", { person: TOM, admin: false })).toBe("Only Priya or an admin can stop this.");
    expect(owners({ messageId: "g1" }).stopRefusal("t", { person: TOM, admin: true })).toBeNull();
  });
});
