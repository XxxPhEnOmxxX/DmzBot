// The asker of a turn that ended is found by that turn's own id (2026-12-17-07), so a later turn of the same
// conversation never stands in for it.
import { describe, expect, it } from "vitest";

import { createTurnActors } from "./turn-actor.ts";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";

describe("an ended turn's asker", () => {
  it("stays that turn's after another person's turn began, and is nobody for a turn never seen", () => {
    const actors = createTurnActors({ lines: () => [], root: () => undefined, handedFor: () => undefined });
    actors.registerTurnActor("room", "first", { kind: "person", person: ANA });
    actors.turnEnded("room", "first", "turn-1");
    actors.registerTurnActor("room", "second", { kind: "person", person: BIA });
    expect(actors.endedTurnActor("room", "turn-1")).toBe(ANA);
    expect(actors.endedTurnActor("room", "turn-2")).toBeNull();
    expect(actors.endedTurnActor("elsewhere", "turn-1")).toBeNull();
    expect(actors.endedTurnActor("room", undefined)).toBeNull();
  });

  it("is a requester only when a person asked: a routine's, webhook's or app event's turn has none, however it was handed on", () => {
    const actors = createTurnActors({ lines: () => [], root: () => undefined, handedFor: () => undefined });
    const origins = {
      asked: { kind: "person", person: ANA }, handed: { kind: "handoff", from: { kind: "person", person: ANA } },
      routine: { kind: "author", person: ANA }, passedOn: { kind: "handoff", from: { kind: "handoff", from: { kind: "author", person: ANA } } },
    } as const;
    for (const [name, origin] of Object.entries(origins)) {
      actors.registerTurnActor("room", name, origin);
      actors.turnEnded("room", name, `turn-${name}`);
      expect(actors.endedTurnActor("room", `turn-${name}`), name).toBe(ANA);
    }
    expect(Object.keys(origins).map((name) => actors.endedRequester("room", `turn-${name}`))).toEqual([ANA, ANA, null, null]);
    expect(actors.endedRequester("room", "never seen")).toBeNull();
  });
});

it("names a conversation's latest turn: its own key, and the person or the automation it acts for", () => {
  const actors = createTurnActors({ lines: () => [], root: () => undefined, handedFor: () => undefined });
  expect(actors.latestTurn("room")).toBeNull();
  actors.registerTurnActor("room", "first", { kind: "person", person: ANA });
  const first = actors.latestTurn("room")!;
  expect(first).toMatchObject({ person: ANA });
  expect(first.key).not.toContain("room");
  actors.registerTurnActor("room", "second", { kind: "handoff", from: { kind: "author", person: BIA, item: "r1" } });
  expect(actors.latestTurn("room")).toMatchObject({ person: BIA, automation: "r1" });
  expect(actors.latestTurn("room")!.key).not.toBe(first.key);
});
