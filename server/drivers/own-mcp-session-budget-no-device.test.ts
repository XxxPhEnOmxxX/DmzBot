// A server-mode session never uses the phone: the budget of its own MCP servers (browser, data, email, computer) is
// fixed numbers that do not depend on the "device" catalog. Written before the phone leaves, to pass before and after.
import { describe, expect, it } from "vitest";

import { CLOUD_COMPUTER_TOOLS } from "../cloud-computer-tools.ts";
import { DATA_TOOLS } from "../data/tools.ts";
import { EMAIL_TOOLS } from "../email/tools.ts";
import { ANTIGRAVITY_CLI_TOOL_BUDGET, type ListedTool } from "../tool-list-budget.ts";
import { BROWSER_CATALOG, sessionToolShares } from "./own-mcp-session-budget.ts";

const catalog = (tools: unknown) => tools as readonly ListedTool[];

describe("a session without a phone", () => {
  const lists = [BROWSER_CATALOG, catalog(DATA_TOOLS), catalog(EMAIL_TOOLS), catalog(CLOUD_COMPUTER_TOOLS)];

  it("shares the native CLI's budget among browser, data, email and computer as these fixed byte counts", () => {
    expect(ANTIGRAVITY_CLI_TOOL_BUDGET).toBe(55_000);
    expect(sessionToolShares(lists, ANTIGRAVITY_CLI_TOOL_BUDGET)).toEqual({ shares: [28_933, 8_298, 10_858, 6_908], bytes: 42_120, fits: true });
  });

  it("gives each list the same share whatever order the other three come in, and never more than the budget in all", () => {
    const { shares } = sessionToolShares(lists, ANTIGRAVITY_CLI_TOOL_BUDGET);
    const reversed = sessionToolShares([...lists].reverse(), ANTIGRAVITY_CLI_TOOL_BUDGET).shares.reverse();
    expect(reversed.map((share, index) => Math.abs(share - shares[index]!)).every((diff) => diff <= 1)).toBe(true);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeLessThanOrEqual(ANTIGRAVITY_CLI_TOOL_BUDGET);
  });
});
