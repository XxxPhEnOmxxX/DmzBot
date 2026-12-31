import { describe, expect, it } from "vitest";

import { CONNECTION_IDS } from "../shared/connections.ts";
import { limitsOfDefaults, neverWiderThan, onlyNarrows } from "./never-wider.ts";
import type { BotRecord } from "./store.ts";

type Limits = Partial<BotRecord>;
const within = (bot: Limits, limit: Limits) => ({ ...bot, ...neverWiderThan(bot, limit) });

describe("a bot kept within another's limits", () => {
  it("takes nothing from one with no limit, and nothing that would open it", () => {
    expect(neverWiderThan({}, {})).toEqual({});
    const closed: Limits = { approvalMode: "ask", browser: false, computer: "off", mcpServers: [], toolsOff: ["web"], networkAllow: ["a.example"], outbound: { policy: "ask" } };
    expect(neverWiderThan(closed, {})).toEqual({});
    expect(neverWiderThan(closed, { approvalMode: "full", browser: true, computer: "cloud", alwaysAllow: ["Bash"], cwd: "/x", teamFilesEdit: true, outbound: { policy: "allow" } })).toEqual({});
  });

  it("asks as much as the other does, and at least Ask where the other is Custom or still waiting for its grant", () => {
    expect(within({ approvalMode: "full" }, { approvalMode: "edits" })).toMatchObject({ approvalMode: "edits", autoApprove: false });
    expect(within({}, { approvalMode: "auto" })).toMatchObject({ approvalMode: "auto", autoApprove: true });
    expect(within({ approvalMode: "auto", autoApprove: true }, { approvalMode: "custom" })).toMatchObject({ approvalMode: "ask", autoApprove: false });
    expect(within({}, { approvalMode: "full", approvalGrant: { requestedAt: 1 } as unknown as BotRecord["approvalGrant"] })).toMatchObject({ approvalMode: "ask" });
    expect(neverWiderThan({ approvalMode: "ask" }, { approvalMode: "auto" })).toEqual({});
  });

  it("keeps only the apps, tools, accounts and servers both have", () => {
    expect(within({ connectorTools: { gmail: { tools: "*" }, slack: { tools: ["A", "B"] }, notion: { tools: "*" } } }, { connectorTools: { gmail: { tools: ["READ"] }, slack: { tools: ["B", "C"] } } }).connectorTools)
      .toEqual({ gmail: { tools: ["READ"] }, slack: { tools: ["B"] } });
    expect(within({ connectorScopes: { apps: { gmail: "write", slack: "read" }, accounts: { gmail: ["one", "two"] } } }, { connectorScopes: { apps: { gmail: "read", slack: "write" }, accounts: { gmail: ["two"], slack: ["s"] } } }).connectorScopes)
      .toEqual({ apps: { gmail: "read", slack: "read" }, accounts: { gmail: ["two"], slack: ["s"] } });
    // No account in common is no app, never every account.
    expect(within({ connectorScopes: { apps: { gmail: "write" }, accounts: { gmail: ["one"] } } }, { connectorScopes: { apps: { gmail: "write" }, accounts: { gmail: ["two"] } } }).connectorScopes).toEqual({ apps: {} });
    // An app its levels turn on is given its tools back as the bot is read, so it leaves both.
    expect(within({ connectorTools: {}, connectorScopes: { apps: { gmail: "write" } } }, { connectorTools: { gmail: { tools: "*" } } })).toEqual({ connectorTools: {}, connectorScopes: { apps: {} } });
    expect(within({ mcpServers: ["a", "b"] }, { mcpServers: ["b", "c"] }).mcpServers).toEqual(["b"]);
    expect(within({}, { connectorScopes: { apps: { gmail: "read" }, off: { slack: { level: "write" } } } }).connectorScopes).toEqual({ apps: { gmail: "read" } });
  });

  it("denies what either denies, and reaches only the places both reach", () => {
    expect(within({ toolScope: { deny: ["native:Bash"] } }, { toolScope: { allow: ["native:Read"], deny: ["native:Write"] } }).toolScope).toEqual({ allow: ["native:Read"], deny: ["native:Bash", "native:Write"] });
    expect(within({ networkAllow: ["a.example"] }, { networkAllow: ["b.example"] }).networkAllow).toEqual(["none.invalid"]);
  });

  it("has off what the other's profile turns off, whether or not it has a profile of its own", () => {
    expect(within({}, { capabilityProfile: "support", toolsOn: ["images"] })).toEqual({ capabilityProfile: "support", toolsOn: ["images"] });
    expect(within({ capabilityProfile: "support", toolsOn: ["images", "voice"] }, { capabilityProfile: "support", toolsOn: ["voice"] }).toolsOn).toEqual(["voice"]);
    const other = neverWiderThan({ capabilityProfile: "chief" }, { capabilityProfile: "support", toolsOn: ["images"] }, ({ capabilityProfile }) => (capabilityProfile === "support" ? ["images", "voice", "memory"] : []));
    expect(other).toEqual({ toolsOff: ["voice"], memoryEnabled: false });
  });

  it("is connected only to what both are, and to nothing when the other's list is missing", () => {
    expect(within({ connections: ["web", "data", "browser"] }, { connections: ["browser", "web", "images"] }).connections).toEqual(["web", "browser"]);
    for (const limit of [{}, { connections: [] }]) expect(within({ connections: ["web"] }, limit).connections).toEqual([]);
    expect(neverWiderThan({ connections: ["web"] }, { connections: ["web", "data"] })).toEqual({});
    expect(neverWiderThan({}, { connections: ["web"] })).toEqual({});
  });

  it("works where the other works at most", () => {
    expect(within({}, { computer: "local" }).computer).toBe("browser");
    expect(within({ computer: "cloud" }, { computer: "off" }).computer).toBe("off");
    expect(neverWiderThan({ computer: "off" }, { computer: "browser" })).toEqual({});
  });
});

describe("what someone may ask of a bot they make", () => {
  const less = (asked: Record<string, unknown>, limit: Limits = {}) => [...onlyNarrows(asked, limit)];
  it("is less than the default, or the same", () => {
    expect(less({ approvalMode: "ask", connectorTools: { gmail: { tools: ["A"] } }, mcpServers: ["a"], composio: false, computer: "off", browserProfile: "guest" }, { approvalMode: "auto" }))
      .toEqual(["approvalMode", "composio", "connectorTools", "mcpServers", "computer", "browserProfile"]);
    expect(less({ approvalMode: "auto", composio: true, mcpServers: ["b"], connectorTools: { slack: { tools: "*" } } }, { approvalMode: "ask", composio: false, mcpServers: ["a"], connectorTools: {} })).toEqual([]);
  });
  it("never gives a machine, a folder or a tool that stops asking", () => {
    expect(less({ computer: "browser", cwd: "/x", alwaysAllow: ["Bash"], browserProfile: "work", cloudBackend: "vps" })).toEqual([]);
  });
  it("reads null in the defaults as nothing chosen", () => {
    expect(limitsOfDefaults({ mcpServers: null, toolScope: null, approvalMode: "ask" })).toEqual({ approvalMode: "ask", connections: [...CONNECTION_IDS] });
  });
  it("is no bot, so defaults that say nothing of connections take none away", () => {
    expect(neverWiderThan({ connections: ["web", "computer"] }, limitsOfDefaults({}))).toEqual({});
  });
});

it("leaves a built-in skill only where the limit has it too", () => {
  expect(within({ connections: ["dmzbot-docs", "social-posts"] }, { connections: ["social-posts"] }).connections).toEqual(["social-posts"]);
});
