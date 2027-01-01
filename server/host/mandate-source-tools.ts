// The tools of connected apps an automation may name as the source of a number (2026-12-27-97): what its bots can call in
// a run of it. A run acts for nobody, so only the company's apps count.
// Security invariants: the screen offers this list and a save is held to it; what cannot be read is not in it, and the list
// it starts from holds lookup tools alone, so a bot cannot write a number with a source and read it back as proof.
import type { SourceApp } from "../../shared/mandate.ts";
import { canUseMcpServer } from "../../shared/tool-scope.ts";
import { describeTool } from "../activity.ts";
import { connectorAccessDecision } from "../../shared/connector-scopes.ts";
import { evaluateConnectorTools } from "../connector-verdict.ts";
import type { BotRecord } from "../store.ts";
import { appLabel } from "../team-connections.ts";

export interface SourceToolsDeps {
  bot(id: string): Pick<BotRecord, "composio" | "connectorTools" | "connectorScopes" | "toolScope"> | null | undefined;
  /** Whether connected apps are set up here. */
  configured(): boolean;
  /** The connected apps' lookup tools, by app; `complete` false when their catalogue did not answer. */
  list(): Promise<{ tools: Record<string, readonly { slug: string; name?: string }[]>; complete: boolean }>;
  /** The connected apps' slugs, to tell whose a tool is. */
  connected(): Promise<readonly string[]>;
  /** Why the call route would refuse this bot the tool in a turn that acts for nobody; null when it passes. */
  refusal(botId: string, slug: string): Promise<string | null>;
}

export function createSourceTools(deps: SourceToolsDeps) {
  return async (botIds: readonly string[]): Promise<{ apps: SourceApp[]; complete: boolean }> => {
    try {
      if (!deps.configured()) return { apps: [], complete: true };
      const bots = botIds.flatMap((id) => {
        const bot = deps.bot(id);
        return bot && bot.composio !== false && canUseMcpServer(bot.toolScope, "composio") ? [{ id, bot }] : [];
      });
      if (!bots.length) return { apps: [], complete: true };
      const [listed, connected] = await Promise.all([deps.list(), deps.connected()]);
      const mayCall = async (slug: string) => {
        for (const { id, bot } of bots) {
          if (!evaluateConnectorTools([slug], bot.connectorTools, connected).allowed) continue;
          if (!connectorAccessDecision(bot.connectorScopes, [{ slug }], connected).ok) continue;
          if (await deps.refusal(id, slug) === null) return true;
        }
        return false;
      };
      const apps = await Promise.all(Object.entries(listed.tools).map(async ([app, tools]) => {
        const allowed = await Promise.all(tools.map((tool) => mayCall(tool.slug)));
        return { app: appLabel(app), tools: tools.filter((_, index) => allowed[index]).map((tool) => ({ slug: tool.slug, name: tool.name ?? describeTool(tool.slug).label })) };
      }));
      return { apps: apps.filter((one) => one.tools.length > 0), complete: listed.complete };
    } catch (error) {
      console.warn("mandate: could not read the connected apps' tools", error);
      return { apps: [], complete: false };
    }
  };
}
