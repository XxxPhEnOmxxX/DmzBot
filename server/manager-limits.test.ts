import { describe, expect, it } from "vitest";

import { floorAfter, floorOf, pastFloor } from "./manager-limits.ts";
import { neverWiderThan } from "./never-wider.ts";
import { closeDamagedLimits, OWNERS_LIMITS } from "./stored-limits.ts";
import type { BotRecord } from "./store.ts";

const bot = (limits: Partial<BotRecord>) => ({ id: "b", ...limits }) as BotRecord;
const off = ({ capabilityProfile }: Pick<BotRecord, "capabilityProfile">) => (capabilityProfile ? ["voice", "data"] as const : []);

describe("the floor who manages a bot puts", () => {
  it("has every limit an owner sets, each alone", () => {
    const closed: Partial<BotRecord> = { composio: false, connectorTools: {}, connectorScopes: { apps: {} }, mcpServers: [], toolsOff: ["web"], capabilityProfile: "support", browser: false,
      helperModel: false, memoryEnabled: false, memoryUpkeep: false, memoryLearnAboutMe: false, voiceNotes: false };
    expect(Object.keys(floorOf(closed)!).sort()).toEqual([...OWNERS_LIMITS].sort());
    expect(floorOf({ composio: true, toolsOff: [], voiceNotes: true })).toBeUndefined();
  });

  it("says nothing of connections: having none is how every bot starts, not what someone closed", () => {
    expect(floorOf({ connections: [] })).toBeUndefined();
    const connected = { id: "b", connections: ["web", "data"] } as unknown as BotRecord, less = { ...connected, connections: ["web"] } as BotRecord;
    expect(floorAfter(connected, less, () => [], true)).toBeUndefined();
    expect(pastFloor({ ...less, managerLimits: { toolsOff: ["pages"] } } as BotRecord, { connections: ["web", "data"] }, () => [])).toBeNull();
  });

  it("stays where it was when who manages opens only part of what the owner closed", () => {
    const held = { mcpServers: ["a", "b"] };
    expect(floorAfter(bot({ mcpServers: [], managerLimits: held }), bot({ mcpServers: ["a"] }), off, true)).toEqual(held);
    expect(floorAfter(bot({ mcpServers: [], managerLimits: held }), bot({ mcpServers: ["a", "c"] }), off, true)).toEqual({ mcpServers: ["a", "c"] });
  });

  it("is moved back, never put, by an owner who manages too", () => {
    expect(floorAfter(bot({}), bot({ browser: false }), off, false)).toBeUndefined();
    expect(floorAfter(bot({ browser: false, managerLimits: { browser: false } }), bot({ browser: true }), off, false)).toBeUndefined();
  });

  it("holds a profile with its exceptions, and goes when the profile does", () => {
    const held = floorAfter(bot({}), bot({ capabilityProfile: "support", toolsOn: ["voice"] }), off, true);
    expect(held).toEqual({ capabilityProfile: "support", toolsOn: ["voice"] });
    const now = bot({ capabilityProfile: "support", toolsOn: ["voice"], managerLimits: held });
    expect(pastFloor(now, { toolsOn: [] }, off)).toBeNull();
    expect(pastFloor(now, { toolsOn: ["voice", "data"] }, off)).toBe("toolsOn");
    expect(floorAfter(now, bot({}), off, true)).toBeUndefined();
  });

  it("does not take from the bot what it was given past it since", () => {
    const now = bot({ mcpServers: ["a", "new"], managerLimits: { mcpServers: ["a"] } });
    expect(pastFloor(now, { mcpServers: ["new"] }, off)).toBeNull();
    expect(pastFloor(now, { mcpServers: ["a", "new", "other"] }, off)).toBe("mcpServers");
  });

  it("does not mind the order, nor an app with no account picked", () => {
    const scopes = { apps: { gmail: "read", slack: "write" }, accounts: { slack: [] } } as const;
    const now = bot({ connectorScopes: structuredClone(scopes) as never, managerLimits: { connectorScopes: structuredClone(scopes) as never } });
    expect(pastFloor(now, { connectorScopes: { apps: { slack: "write", gmail: "read" }, accounts: { slack: [] } } }, off)).toBeNull();
    expect(pastFloor(now, { connectorScopes: { apps: { gmail: "read", slack: "write" } } }, off)).toBe("connectorScopes");
  });

  it("goes to a bot this one makes, on top of its own", () => {
    expect(neverWiderThan({}, { managerLimits: { mcpServers: ["a"] } }).managerLimits).toEqual({ mcpServers: ["a"] });
    expect(neverWiderThan({ managerLimits: { mcpServers: ["a", "b"], browser: false } }, { managerLimits: { mcpServers: ["b"] } }).managerLimits).toEqual({ mcpServers: ["b"], browser: false });
  });

  it("damaged on disk, opens nothing until who manages says what holds", () => {
    for (const value of ["x", { browser: "no" }, { sumiu: false }, { capabilityProfile: "sumiu" }]) {
      const broken = bot({ managerLimits: value as never });
      expect(closeDamagedLimits(broken)).toEqual(["managerLimits"]);
      expect(broken.browser).toBeUndefined();
      expect(broken.managerLimits).toMatchObject({ browser: false, mcpServers: [] });
    }
  });
});
