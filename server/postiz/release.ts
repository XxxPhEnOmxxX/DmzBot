// Which list of released internal addresses opens server mode's fixed blocks for a company MCP server (ADR 0012, 5.5 to
// 5.7; ADR 0025): the `postiz` entry the Apps card manages takes `apps`, every other URL server of config.json takes `mcp`,
// each at the address the entry has now. A fetch and a broker grant are marked with this, so the identity is the server:
// another one pointing at the same address gets no mark of it. A server each person signs in to with their own key is a
// company server too: its address is the administrator's.
import { POSTIZ_SERVER } from "../../shared/postiz.ts";
import type { AppConfig } from "../config.ts";
import { isRemoteMcpServer, parseStoredMcpServer, type StoredRemoteMcpServer } from "../mcp-registry.ts";
import { savedEntry, type InternalAddress } from "../internal-addresses.ts";
import { type Connector, connectorOn } from "../safe-fetch.ts";
import { postizEntryMethod } from "./connection.ts";

type Config = Pick<AppConfig, "mcpServers" | "postiz">;

let source: (() => Config) | null = null;

/** The server's config (server/host/internal-addresses.ts); null marks nothing. */
export function setPostizReleaseConfig(next: (() => Config) | null): void {
  source = next;
}

function entryOf(name: string): StoredRemoteMcpServer | null {
  const raw = source?.().mcpServers?.[name];
  if (raw === undefined) return null;
  const parsed = parseStoredMcpServer(name, raw);
  return parsed.ok && isRemoteMcpServer(parsed.server) && !parsed.server.runsOn ? (parsed.server as StoredRemoteMcpServer) : null;
}

function managedUrl(): string | null {
  const server = entryOf(POSTIZ_SERVER);
  return server && postizEntryMethod(server, source!().postiz) !== null ? server.url : null;
}

/** Security: the mark for requests to the MCP server `name`, with whoever's login or key; none for a server the company
 * didn't configure by URL. */
export function mcpConnector(name: string): Connector | undefined {
  // The card's Postiz, also while it is being connected.
  if (name === POSTIZ_SERVER && (!entryOf(name) || managedUrl() !== null)) return connectorOn("apps", managedUrl);
  if (!entryOf(name)) return undefined;
  return connectorOn("mcp", () => (name === POSTIZ_SERVER && managedUrl() !== null ? null : entryOf(name)?.url ?? null));
}

/** The one `mcp` entry that releases a company server's address: what a process that doesn't read the server's lists is
 * handed for it (the remote MCP proxy, where turns aren't boxed). Null for any other address. */
export function mcpReleaseFor(url: string): InternalAddress | null {
  const target = new URL(url);
  const company = Object.keys(source?.().mcpServers ?? {}).some((name) => {
    const address = mcpConnector(name);
    const configured = address?.use === "mcp" ? address() : null;
    return configured !== null && URL.canParse(configured) && new URL(configured).origin === target.origin;
  });
  const scheme = target.protocol === "https:" ? "https" : "http";
  return company ? savedEntry("mcp", { scheme, host: target.hostname, port: Number(target.port) || (scheme === "https" ? 443 : 80) }) : null;
}
