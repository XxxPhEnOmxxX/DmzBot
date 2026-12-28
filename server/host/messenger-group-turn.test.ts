import { describe, expect, it } from "vitest";

import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { assertToolScopeSupported } from "../../shared/tool-scope-support.ts";
import { groupTurn } from "./messenger-group-turn.ts";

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
