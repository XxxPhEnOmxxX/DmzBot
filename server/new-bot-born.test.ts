import { describe, expect, it } from "vitest";

import { botModel } from "./bot-models.ts";
import type { Connecting } from "./host/may-connect.ts";
import { newBotBorn } from "./new-bot-start.ts";
import type { BotRecord } from "./store.ts";

const who = (more: Partial<Connecting> & { permissions?: string[] } = {}): Connecting =>
  ({ person: "rui", holds: (permission) => more.permissions?.includes(permission) === true, edits: true, responds: false, ...more });
const model = { ...botModel({}, "new")!, connections: ["web", "browser", "computer"] as const, apps: ["calendar"], servers: ["stock"] };
const born = (maker: Connecting, floor: Partial<BotRecord> = {}, granted: string[] = []) =>
  newBotBorn(model, maker, { id: "", createdBy: "rui", managerLimits: floor } as BotRecord, { granted: (resource) => granted.includes(resource), personApps: () => [] }, () => []);

describe("what a new bot would be born with, told before it is made", () => {
  it("connects of the model only what the maker may, and names the rest with whom to ask", () => {
    expect(born(who(), {}, ["mcp:stock"])).toEqual({
      connected: ["web", "browser"],
      missing: [{ item: "computer", because: "computer", who: "bots.trust" }, { item: "app:calendar", because: "resource", who: "connectors.manage" }],
    });
  });

  it("leaves out what who manages closed", () => {
    expect(born(who(), { browser: false }).connected).toEqual(["web"]);
  });
});
