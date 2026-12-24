// What a change to config.json's MCP servers does to the company's releases (ADR 0025): a removed server leaves none
// behind, and a server that becomes one bot's own is released to that bot.
import { botTarget, mcpResource } from "../../shared/resource-grants.ts";
import { onConfigSaved } from "../config.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";

type Releases = Pick<ResourceGrants, "grant" | "revoke" | "forgetResource">;

const watchers = new Set<Releases>();

const owner = (entry: unknown): string | undefined => {
  const bot = (entry as { bot?: unknown } | null | undefined)?.bot;
  return typeof bot === "string" && bot ? bot : undefined;
};

/** config.json's `mcpServers` went from `before` to `after`. */
export function mcpSectionChanged(before: unknown, after: unknown): void {
  const was = (before ?? {}) as Record<string, unknown>, is = (after ?? {}) as Record<string, unknown>;
  for (const releases of watchers) {
    for (const name of Object.keys(was)) if (!Object.hasOwn(is, name)) releases.forgetResource(mcpResource(name), "system");
    for (const [name, entry] of Object.entries(is)) {
      const bot = owner(entry), had = Object.hasOwn(was, name) ? owner(was[name]) : undefined;
      if (bot === had) continue;
      if (had) releases.revoke(mcpResource(name), botTarget(had), "system");
      if (bot) releases.grant(mcpResource(name), botTarget(bot), "system");
    }
  }
}

/** Keeps `releases` in step with every save, and with a reload of the file (config-reload.ts). Returns how to stop. */
export function watchMcpGrants(releases: Releases): () => void {
  watchers.add(releases);
  return () => { watchers.delete(releases); };
}

// A releases table that cannot be written fails closed (nothing is released), and never takes the save down with it.
onConfigSaved((before, after) => {
  try {
    mcpSectionChanged(before.mcpServers, after.mcpServers);
  } catch (error) {
    console.error("the releases of the MCP servers could not follow the change:", error);
  }
});

/** When taking a release back stops the bot's calls: at once only where they go through the credential broker (a URL
 * server, turns boxed). Elsewhere the engine holds the server itself, so the turn in progress keeps it. A call already
 * on its way finishes either way. */
export function mcpCutTakesEffect(name: string, stored: unknown, brokered: boolean): "now" | "next-turn" {
  const parsed = parseStoredMcpServer(name, stored);
  return brokered && parsed.ok && isRemoteMcpServer(parsed.server) ? "now" : "next-turn";
}
