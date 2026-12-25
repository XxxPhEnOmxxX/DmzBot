// How a tool of the person's own MCP server counts (server/action-class.ts), as the agent and the server's editor show
// and change it. Lowering widens what a bot does without asking, so whoever lowers it through a bot confirms on a card.
import type { ToolClass, ToolClasses } from "../shared/action-class.ts";
import { classOf } from "./action-class.ts";
import type { McpProbeTool } from "./mcp-probe.ts";

const RANK: Record<ToolClass, number> = { read: 0, write: 1, "send-pay": 2, "grant-access": 3, delete: 4 };

export function toolClassNow(server: string, tool: string, saved: ToolClass | undefined, declared?: McpProbeTool): ToolClass {
  return classOf({ tool, server, args: {}, threadId: "", ...(saved ? { override: saved } : {}), ...(declared ? { declared } : {}) }) ?? "read";
}

/** Judged by the name alone, never by what the server says about itself: that can only ask for one yes too many. Saving
 * "read" always counts, since it then holds whatever the server declares later. */
export function lowersToolClass(server: string, tool: string, saved: ToolClass | undefined, next: ToolClass): boolean {
  return RANK[next] < RANK[toolClassNow(server, tool, saved)] || (next === "read" && saved !== "read");
}

export function toolClassRows(server: string, tools: readonly McpProbeTool[], saved: ToolClasses | undefined) {
  return tools.map((tool) => {
    const decided = saved && Object.hasOwn(saved, tool.name) ? saved[tool.name] : undefined;
    return { tool: tool.name, counts: toolClassNow(server, tool.name, decided, tool), ...(decided ? { decided: true } : {}) };
  });
}
