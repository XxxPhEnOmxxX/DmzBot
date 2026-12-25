// Which of DmzBot's own MCP servers may be listed without the closed marker of their schemas when a session is at its
// shortest (tool-list-budget.ts, Opens).
import type { HarnessMcpKind } from "../harness-mcp-request.ts";

/** Not the browser: its engine, an external program, reads the arguments itself. */
export const ownSchemasMayOpen = (kind: "agents" | HarnessMcpKind): boolean => kind !== "browser";
