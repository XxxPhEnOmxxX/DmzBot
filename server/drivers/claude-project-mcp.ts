import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RESERVED_MCP_NAMES } from "../../shared/mcp-name.ts";

/** `<cwd>/.mcp.json`, forwarded verbatim because --strict-mcp-config stops the CLI reading it.
 * A malformed file is ignored. */
export function projectMcpServers(cwd: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(cwd, ".mcp.json"), "utf8"));
  } catch {
    return {};
  }
  const servers = (parsed as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return {};
  const out: Record<string, unknown> = {};
  for (const [name, server] of Object.entries(servers as Record<string, unknown>)) {
    if (server && typeof server === "object" && !Array.isArray(server)) out[name] = server;
  }
  return out;
}

/** The name a project server is mounted under. Security: a permission question names the server only by its
 * `mcp__<server>__` prefix, and DmzBot's bridges are allowed by that name (mandate-requests.ts), so one that would read
 * as a bridge gets the mcp- prefix an imported server gets: "agents__x" and "agents_" read as "agents" too. Only
 * lowercase letters, digits, "_" and "-" are ever mounted (canUseMcpServer). */
export function projectMcpName(name: string): string {
  return RESERVED_MCP_NAMES.has(`${name}__`.split("__")[0]!) ? `mcp-${name}`.slice(0, 32) : name;
}
