import { describe, expect, it } from "vitest";

import { BACKUP_TREATMENT } from "./team-backup-fields.ts";
import { CLOSED_WHEN_DAMAGED, closeDamagedLimits } from "./stored-limits.ts";
import type { BotRecord } from "./store.ts";
import { TOOL_GROUPS } from "../shared/tool-groups.ts";

const bot = (fields: Record<string, unknown>) => ({ id: "b", name: "Cotador", ...fields }) as unknown as BotRecord;
const closed = (fields: Record<string, unknown>) => { const one = bot(fields); return { fields: closeDamagedLimits(one), bot: one as unknown as Record<string, unknown> }; };

describe("a limit saved in a shape nobody reads", () => {
  it.each([
    ["approvalMode", "pedir", "ask"], ["toolsOff", "web", [...TOOL_GROUPS]], ["toolsOff", ["web", "sumiu"], [...TOOL_GROUPS]], ["toolsOn", "web", []],
    ["composio", "nao", false], ["connectorTools", "x", {}], ["connectorScopes", { apps: { gmail: "tudo" } }, { apps: {} }], ["mcpServers", "x", []], ["mcpServers", null, []],
    ["outbound", { policy: "x" }, { policy: "ask" }], ["browser", "nao", false], ["browserProfile", 7, "guest"], ["computer", "x", "off"],
    ["helperModel", "nao", false], ["memoryEnabled", 0, false], ["memoryUpkeep", "nao", false], ["memoryLearnAboutMe", null, false], ["voiceNotes", "nao", false], ["xResearch", "nao", false],
    ["teamFilesEdit", "sim", undefined], ["alwaysAllow", "Bash", undefined], ["cwd", 7, undefined], ["visibility", null, "admins"], ["visibility", { people: "x" }, "admins"],
    ["access", "x", { everyone: "none", people: {} }],
  ])("%s %j is its most closed", (field, value, expected) => {
    const seen = closed({ [field]: value });
    expect(seen.bot[field]).toEqual(expected);
    expect(seen.fields).toContain(field);
  });

  it("keeps the connections it knows, and without a list has none", () => {
    expect(closed({ connections: ["web", "gone", 7, "browser"] })).toMatchObject({ fields: ["connections"], bot: { connections: ["web", "browser"] } });
    for (const value of ["web", { web: true }, null]) expect(closed({ connections: value })).toMatchObject({ fields: ["connections"], bot: { connections: [] } });
    expect(closed({ connections: ["web"] })).toMatchObject({ fields: [], bot: { connections: ["web"] } });
    expect(closed({}).bot).not.toHaveProperty("connections");
  });

  it("keeps the destinations it can read, and with none reaches nowhere instead of everywhere", () => {
    expect(closed({ networkAllow: ["example.com", 7, "not a host"] }).bot.networkAllow).toEqual(["example.com"]);
    for (const value of ["x", [7], { a: 1 }]) expect(closed({ networkAllow: value }).bot.networkAllow).toEqual(["none.invalid"]);
    expect(closed({ networkAllow: [] })).toMatchObject({ fields: [], bot: { networkAllow: [] } });
  });

  it.each([["x"], [{ slack: { level: "tudo" } }], [{ slack: { level: "write", accounts: "x" } }], [{ slack: { level: "write", accounts: [7] } }], [{ slack: null }]])(
    "forgets what a switched-off app had when it reads %j, so it returns as one the bot never had, and keeps the apps that are on", (off) => {
      const on = { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } };
      expect(closed({ connectorScopes: { ...on, off } })).toMatchObject({ fields: ["connectorScopes"], bot: { connectorScopes: on } });
      expect(closed({ connectorScopes: { ...on, off } }).bot.connectorScopes).not.toHaveProperty("off");
      expect(closed({ connectorScopes: { apps: "x", off } }).bot.connectorScopes).toEqual({ apps: {} });
    });

  it("turns off every group for a profile that does not exist, which would turn off none", () => {
    const seen = closed({ capabilityProfile: "sumiu", toolsOn: ["web"], toolsOff: ["data"] });
    expect(seen.bot).toMatchObject({ toolsOff: [...TOOL_GROUPS] });
    expect(seen.bot).not.toHaveProperty("capabilityProfile");
    expect(seen.bot).not.toHaveProperty("toolsOn");
    expect(seen.fields).toEqual(expect.arrayContaining(["capabilityProfile", "toolsOff"]));
  });

  it("asks in a conversation whose own level is damaged", () => {
    const seen = closed({ approvalMode: "full", tasks: [{ threadId: "t", approvalMode: "x" }, { threadId: "u", approvalMode: "auto" }] });
    expect(seen.bot.tasks).toEqual([{ threadId: "t", approvalMode: "ask", autoApprove: false }, { threadId: "u", approvalMode: "auto" }]);
    expect(seen.fields).toEqual(["approvalMode"]);
  });

  it("leaves a tool selection as it is: read as none allowed, and the turn says so", () => {
    expect(closed({ toolScope: { allow: "all" } })).toMatchObject({ fields: [], bot: { toolScope: { allow: "all" } } });
  });

  it("changes nothing of a bot whose limits are all readable, nor adds what it never had", () => {
    const fine = { approvalMode: "auto", autoApprove: true, toolsOff: ["web"], capabilityProfile: "support", toolScope: { deny: ["native:Bash"] }, composio: true, connectorTools: { gmail: { tools: "*" } },
      connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] }, off: { slack: { level: "write", accounts: ["ca_2"] } } }, mcpServers: ["crm"], outbound: { policy: "allow" }, networkAllow: ["*.example.com:443"], browser: true, computer: "cloud",
      visibility: { people: ["p_aaaaaaaaaaaaaaaaaaaaaa"] }, access: { everyone: "chat", people: {} }, memoryEnabled: true, cwd: "/srv", alwaysAllow: ["Bash"] };
    for (const fields of [fine, {}]) expect(closed(fields)).toEqual({ fields: [], bot: { id: "b", name: "Cotador", ...fields } });
  });

  it("has an answer for every field a backup calls a limit or closes", () => {
    const limits = Object.entries(BACKUP_TREATMENT).filter(([, treatment]) => ["limit", "effect", "asked", "closed"].includes(treatment)).map(([field]) => field);
    expect(Object.keys(CLOSED_WHEN_DAMAGED)).toEqual(expect.arrayContaining(limits));
  });
});
