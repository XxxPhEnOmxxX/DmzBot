// A tool list cut to its shortest stops saying our schemas are closed (tool-list-budget.ts). This holds what that hint
// never enforced: each way a call reaches us refuses an argument a tool does not advertise, or reads past it.
import { describe, expect, it } from "vitest";

import { cloudComputerCallProblem, CLOUD_COMPUTER_TOOLS } from "./cloud-computer-tools.ts";
import { dataRpc, type DataRpcDeps } from "./data/rpc.ts";
import { DATA_TOOLS } from "./data/tools.ts";
import { BROWSER_CATALOG } from "./drivers/own-mcp-session-budget.ts";
import { ownSchemasMayOpen } from "./drivers/own-schemas-open.ts";
import { emailToolCallProblem, EMAIL_TOOLS } from "./email/tools.ts";
import { toolsForShareProfile, toolListShareProfile, type ListedTool } from "./tool-list-budget.ts";

const extra = { unadvertised: true };

describe("an argument a tool does not advertise", () => {
  it("is refused by Data before anything runs", async () => {
    const touched: string[] = [];
    const deps = new Proxy({ assertActive: () => {} }, { get: (target, key) => (key in target ? target[key as "assertActive"] : (touched.push(String(key)), undefined)) }) as unknown as DataRpcDeps;
    const answer = await dataRpc({ method: "tools/call", params: { name: "data_describe", arguments: extra } }, deps);
    expect(answer).toMatchObject({ isError: true });
    expect(touched).toEqual([]);
    expect(DATA_TOOLS.every((tool) => (tool.inputSchema as { additionalProperties?: unknown }).additionalProperties === false)).toBe(true);
  });

  it("is refused by every Email and cloud computer tool", () => {
    for (const tool of EMAIL_TOOLS) expect(emailToolCallProblem(tool.name, extra)).toMatch(/do not match/);
    for (const tool of CLOUD_COMPUTER_TOOLS) expect(cloudComputerCallProblem(tool.name, extra)).toMatch(/do not match/);
  });
});

describe("the browser, whose engine reads the arguments itself", () => {
  it("keeps its schemas closed however tight the session", () => {
    expect(ownSchemasMayOpen("browser")).toBe(false);
    for (const kind of ["agents", "data", "computer", "email"] as const) expect(ownSchemasMayOpen(kind)).toBe(true);
    const shown = toolsForShareProfile(BROWSER_CATALOG as ListedTool[], toolListShareProfile(100), undefined, ownSchemasMayOpen("browser"));
    expect(shown.every((tool) => (tool.inputSchema as { additionalProperties?: unknown }).additionalProperties === false)).toBe(true);
  });
});
