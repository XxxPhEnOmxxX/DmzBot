import { describe, expect, it } from "vitest";

import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { assertToolScopeSupported } from "../../shared/tool-scope-support.ts";
import { confinesGroups, groupTurn } from "./messenger-group-turn.ts";

describe("what a turn of a group may use, of what its bot may", () => {
  const agents = (scope: unknown, name: string) => allowsTool(groupTurn(scope, "claudeAgent").toolScope, { kind: "mcp", server: "agents", name });

  it("is the server's own tools, and no other server", () => {
    for (const scope of [undefined, { allow: ["native:*", "mcp:agents:*", "mcp:crm:*"] }, { allow: ["mcp:crm:*"] }, { deny: ["mcp:crm:pay"] }]) {
      for (const server of ["crm", "email", "data", "browser", "composio"]) expect(canUseMcpServer(groupTurn(scope, "claudeAgent").toolScope, server), server).toBe(false);
    }
    expect(agents(undefined, "skills_list")).toBe(true);
  });

  it("is never more than the bot's own selection", () => {
    expect([agents({ allow: ["mcp:agents:memory_update"] }, "memory_update"), agents({ allow: ["mcp:agents:memory_update"] }, "skills_list")]).toEqual([true, false]);
    expect([agents({ deny: ["mcp:agents:memory_update"] }, "memory_update"), agents({ deny: ["mcp:agents:memory_update"] }, "skills_list")]).toEqual([false, true]);
    expect(agents({ allow: ["native:*"] }, "skills_list")).toBe(false);
    for (const broken of [null, "all", { allow: "mcp:agents:*" }, { other: [] }]) expect(agents(broken, "skills_list"), "one that cannot be read").toBe(false);
  });

  it("keeps out of the engine a word about its own tools that Codex would not take", () => {
    const scope = { allow: ["native:Read"], deny: ["native:Bash"] };
    expect(groupTurn(scope, "codex").toolScope).toEqual({ allow: ["native:*"], deny: [] });
    expect(assertToolScopeSupported("codex", groupTurn(undefined, "codex").toolScope)).toBeDefined();
    expect(groupTurn(scope, "claudeAgent").toolScope).toEqual({ allow: [], deny: [] });
  });
});

describe("whether a bot can be in a group", () => {
  const can = (guestTurns: string | undefined, env = {}, kind = "claudeAgent") => confinesGroups({ engineOf: (bot) => (bot === "b" ? { driverKind: kind, adapter: { capabilities: { guestTurns } } } : undefined), env })("b");
  it("is whether its engine confines a turn, with none of the machine's own setup in it", () => {
    expect([can("confined"), can("refused"), can(undefined)]).toEqual([true, false, false]);
    expect(can("confined", { DMZ_CLAUDE_INHERIT_USER_CONFIG: "1" })).toBe(false);
    expect(can("confined", { DMZ_CLAUDE_INHERIT_USER_CONFIG: "1" }, "mistral"), "it loads no setup of the machine").toBe(true);
    expect(confinesGroups({ engineOf: () => undefined, env: {} })("b")).toBe(false);
  });

  // Security: Codex keeps the words of a session in databases of its own, which nothing here deletes (2026-12-29-22), so
  // what the term of a group promises cannot be kept there.
  it("is never a Codex's, however it confines", () => {
    expect([can("confined", {}, "codex"), can("confined", { DMZ_CLAUDE_INHERIT_USER_CONFIG: "1" }, "codex")]).toEqual([false, false]);
  });
});
