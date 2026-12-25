// How each tool of an MCP server of the person's own counts, in the server's editor. The person who lowers one here is the
// one confirming it, so there is no card. Mounted by routes/mcp-servers.ts; needs connectors.manage like its siblings.
import { TOOL_CLASSES, type ToolClass } from "../../shared/action-class.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import type { McpProbeResult } from "../mcp-probe.ts";
import { toolClassRows } from "../mcp-tool-classes.ts";
import { mcpServerNotFound, parseStoredMcpServer } from "../mcp-registry.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface McpToolClassRouteDeps {
  cfg: { mcpServers?: Record<string, unknown> };
  config: McpConfig;
  /** Whose own connection and lent computers this request lists a server's tools with. */
  testAs(auth: RequestAuth, name: string): { person: NonNullable<Parameters<McpConfig["test"]>[1]["person"]>; lender: string | null };
}

export function createMcpToolClassRoutes(deps: McpToolClassRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const listed = /^\/api\/mcp\/servers\/([a-z][a-z0-9_-]{0,31})\/tools$/.exec(path);
    const saved = /^\/api\/mcp\/servers\/([a-z][a-z0-9_-]{0,31})\/tool-classes$/.exec(path);
    const name = listed?.[1] ?? saved?.[1];
    if (!name || !((listed && method === "POST") || (saved && method === "PUT"))) return PASS;
    const raw = deps.cfg.mcpServers?.[name];
    const parsed = raw === undefined ? null : parseStoredMcpServer(name, raw);
    if (!parsed?.ok) return json(res, 404, { error: mcpServerNotFound(name) });
    if (saved) {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const body = await readBody(req, 4_096) as { tool?: unknown; class?: unknown } | null;
      const tool = body?.tool, cls = body?.class;
      if (typeof tool !== "string" || !tool || tool.length > 200 || (cls !== null && !TOOL_CLASSES.includes(cls as ToolClass))) {
        return json(res, 400, { error: `Send tool and class: one of ${TOOL_CLASSES.join(", ")}, or null for the default.` });
      }
      const result = deps.config.setToolClass(name, tool, cls as ToolClass | null);
      return "error" in result ? json(res, result.status, { error: result.error }) : json(res, 200, { ok: true });
    }
    // Listing starts the server, as Test does.
    const controller = new AbortController();
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.once("close", disconnect);
    try {
      const result = await deps.config.test(name, { signal: controller.signal, ...deps.testAs(auth, name) });
      if ("error" in result) return json(res, result.status, { error: result.error });
      const probed = result.body as McpProbeResult;
      return probed.ok ? json(res, 200, { tools: toolClassRows(name, probed.tools, parsed.server.toolClasses) }) : json(res, 409, { error: probed.error });
    } finally {
      res.off("close", disconnect);
    }
  };
}
