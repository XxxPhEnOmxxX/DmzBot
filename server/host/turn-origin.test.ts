import { describe, expect, it } from "vitest";

import { OUTSIDE, type WorkOrigin } from "../peer-provenance.ts";
import { createTurnOrigin } from "./turn-origin.ts";

const asked: WorkOrigin = { kind: "user", request: "do it" };
const nodes: Record<string, { rootId: string; origin?: WorkOrigin }> = { step: { rootId: "root" }, root: { rootId: "root", origin: asked }, bare: { rootId: "bare" } };
const originOf = (more: { stopped?: boolean; origin?: WorkOrigin } = {}) => createTurnOrigin({
  node: (id) => nodes[id], request: (thread) => (thread === "t" ? { origin: asked, generations: new Set(["g", "far"]), ...more } : undefined),
  throughMessenger: (_thread, generation) => generation === "far",
});

describe("where a turn's work began", () => {
  it("is its request's, or that of the chain it works for, and outside when neither is known", () => {
    expect(originOf()({ threadId: "t", generation: "g" })).toEqual(asked);
    expect(originOf()({ threadId: "room", generation: "g", roomHandoffId: "step" })).toEqual(asked);
    for (const turn of [{ threadId: "t", generation: "old" }, { threadId: "x", generation: "g" }, { threadId: "t", generation: "g", externalRuntime: {} }, { threadId: "t", generation: "g", roomHandoffId: "bare" }]) {
      expect(originOf()(turn)).toEqual(OUTSIDE);
    }
    expect(originOf({ stopped: true })({ threadId: "t", generation: "g" })).toEqual(OUTSIDE);
  });

  it("says when words from a messenger are in the turn, though it began on the web", () => {
    expect(originOf()({ threadId: "t", generation: "far" })).toEqual({ ...asked, messenger: true });
    expect(originOf()({ threadId: "x", generation: "far" })).toEqual({ ...OUTSIDE, messenger: true });
  });
});
