// Who the `apps` list of released internal addresses opens server mode's fixed blocks for (ADR 0012, 5.5 to 5.7): the
// `postiz` entry the Apps card manages, at the address that entry has now. A fetch and a broker grant are marked with
// this, so the identity is the connector: another server pointing at the same address gets no mark.
import { POSTIZ_SERVER } from "../../shared/postiz.ts";
import type { AppConfig } from "../config.ts";
import { isRemoteMcpServer, parseStoredMcpServer, type StoredRemoteMcpServer } from "../mcp-registry.ts";
import type { Connector } from "../safe-fetch.ts";
import { postizEntryMethod } from "./connection.ts";

type Config = Pick<AppConfig, "mcpServers" | "postiz">;

let source: (() => Config) | null = null;

/** The server's config (server/host/internal-addresses.ts); null marks nothing. */
export function setPostizReleaseConfig(next: (() => Config) | null): void {
  source = next;
}

function managedUrl(): string | null {
  const cfg = source?.();
  const raw = cfg?.mcpServers?.[POSTIZ_SERVER];
  if (raw === undefined) return null;
  const parsed = parseStoredMcpServer(POSTIZ_SERVER, raw);
  if (!parsed.ok || !isRemoteMcpServer(parsed.server)) return null;
  const server = parsed.server as StoredRemoteMcpServer;
  return postizEntryMethod(server, cfg!.postiz) === null ? null : server.url;
}

/** Security: the mark for requests to the MCP server `name`, with whoever's login or key; none for any other server. */
export function mcpConnector(name: string): Connector | undefined {
  return name === POSTIZ_SERVER ? managedUrl : undefined;
}
