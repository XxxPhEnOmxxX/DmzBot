import { describe, expect, it } from "vitest";

import { CAPABILITY_IDS } from "./capabilities.ts";
import { CONNECTION_IDS, connectionsOf, HOW_A_BOT_HAS_IT, isConnectionId } from "./connections.ts";

describe("what is connected to a bot", () => {
  it("is nothing when nothing says so, however that is written", () => {
    for (const bot of [{}, { connections: undefined }, { connections: [] }]) expect(connectionsOf(bot)).toEqual([]);
  });

  it("is each thing once, in the catalogue's order", () => {
    expect(connectionsOf({ connections: ["browser", "web", "data", "web"] })).toEqual(["data", "web", "browser"]);
  });

  it("leaves out what it does not know, and a list that is not one", () => {
    expect(connectionsOf({ connections: ["web", "gone", 7] as never })).toEqual(["web"]);
    for (const connections of ["web", { web: true }, null, 7]) expect(connectionsOf({ connections: connections as never })).toEqual([]);
  });

  it("covers the whole catalogue: a capability is connected, or every bot has it", () => {
    const connected = CAPABILITY_IDS.filter((id) => HOW_A_BOT_HAS_IT[id] === "connected");
    expect(CONNECTION_IDS).toEqual([...connected, "browser", "computer", "dmzbot-docs", "social-posts"]);
    expect(CAPABILITY_IDS.filter((id) => !isConnectionId(id))).toEqual(["memory", "conversations", "cards"]);
    expect(isConnectionId("toString")).toBe(false);
  });
});
