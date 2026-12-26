import { describe, expect, it } from "vitest";

import { mintedTurnBearers } from "./turn-bearers.ts";
import { bearerForGrants, type SessionCredentials } from "../engine-prestart.ts";

describe("the bearers a sandboxed process may be launched with", () => {
  it("are the ones the server minted and still holds: a live turn's, and a conversation's own", () => {
    const session: SessionCredentials = new Map();
    const live = new Map<string, unknown>([["a".repeat(48), {}]]);
    const minted = mintedTurnBearers(session, live);
    expect(minted("a".repeat(48))).toBe(true);
    // An engine started ahead of its turn holds its conversation's bearer while no turn is live.
    const ahead = bearerForGrants(session, "thread", "bot agents", "{}");
    expect(minted(ahead)).toBe(true);
    expect(minted("b".repeat(48)), "a value of the right shape the server never made").toBe(false);
  });

  it("stop passing once the turn or the conversation is gone", () => {
    const session: SessionCredentials = new Map();
    const live = new Map<string, unknown>([["a".repeat(48), {}]]);
    const ahead = bearerForGrants(session, "thread", "bot agents", "{}");
    const minted = mintedTurnBearers(session, live);
    live.clear();
    session.delete("thread");
    expect([minted("a".repeat(48)), minted(ahead)]).toEqual([false, false]);
  });
});
