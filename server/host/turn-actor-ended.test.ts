// The asker of a turn that ended is found by that turn's own id (2026-12-17-07), so a later turn of the same
// conversation never stands in for it.
import { describe, expect, it } from "vitest";

import { createTurnActors } from "./turn-actor.ts";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";

describe("an ended turn's asker", () => {
  it("stays that turn's after another person's turn began, and is nobody for a turn never seen", () => {
    const actors = createTurnActors({ enabled: true, lines: () => [], root: () => undefined, handedFor: () => undefined });
    actors.registerTurnActor("room", "first", { kind: "person", person: ANA });
    actors.turnEnded("room", "first", "turn-1");
    actors.registerTurnActor("room", "second", { kind: "person", person: BIA });
    expect(actors.endedTurnActor("room", "turn-1")).toBe(ANA);
    expect(actors.endedTurnActor("room", "turn-2")).toBeNull();
    expect(actors.endedTurnActor("elsewhere", "turn-1")).toBeNull();
    expect(actors.endedTurnActor("room", undefined)).toBeNull();
  });
});
