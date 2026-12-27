// Tells Automations that a resource of the company was taken from a bot (2026-12-13-12, F6): the release withdrawn, the
// server removed or the app disconnected. One line per automation and resource; its responsible reads it there. Nothing
// runs and nobody is asked: the next run simply has not got the tool.
import { canonicalToolkitSlug } from "../composio-project.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import type { ResourceGrantChange, ResourceKey } from "../../shared/resource-grants.ts";
import type { AutomationItem, AutomationKind } from "./automation-authority.ts";
import type { AutomationLog } from "./automation-log.ts";

export interface ResourceRevokedDeps {
  grants: Pick<ResourceGrants, "subscribe" | "granted">;
  /** Every automation there is, whatever its state. */
  items(): readonly { kind: AutomationKind; item: AutomationItem }[];
  bot(id: string): { mcpServers?: readonly string[] | null; connectorTools?: Record<string, unknown> } | null | undefined;
  log: Pick<AutomationLog, "record">;
  now?(): number;
}

export function watchResourceRevocations({ grants, items, bot, log, now = Date.now }: ResourceRevokedDeps): void {
  /** The bot's own choice had it on: with no choice made, it has every one. */
  const had = (botId: string, resource: ResourceKey): boolean => {
    const found = bot(botId);
    if (!found) return false;
    const name = resource.slice(resource.indexOf(":") + 1);
    if (resource.startsWith("mcp:")) return !found.mcpServers || found.mcpServers.includes(name);
    return !found.connectorTools || Object.keys(found.connectorTools).some((app) => canonicalToolkitSlug(app) === name);
  };
  const botsOf = (item: AutomationItem) => [item.botId, ...item.botIds ?? [], ...(item.botGroups ?? []).flat()];

  grants.subscribe((changes: ResourceGrantChange[]) => {
    // A deleted bot's automations go with it.
    const taken = changes.filter((one) => one.change === "revoked" && one.reason !== "bot-removed");
    if (!taken.length) return;
    const all = items();
    for (const resource of new Set(taken.map((one) => one.resource))) {
      const of = taken.filter((one) => one.resource === resource);
      const targets = new Set(of.map((one) => one.target));
      const reason = of.some((one) => one.reason === "resource-removed") ? "resource-removed" : "release-withdrawn";
      const lost = (botId: string) => (targets.has("all") || targets.has(`bot:${botId}`)) && !grants.granted(botId, resource) && had(botId, resource);
      for (const { kind, item } of all) {
        if (kind === "bot-api") continue;
        if (!botsOf(item).some(lost)) continue;
        log.record({
          at: now(), type: "resource-revoked", subject: { kind, id: item.id }, source: resource, reason, needsAttention: true,
          ...(item.createdBy ? { responsible: item.createdBy } : {}),
        });
      }
    }
  });
}
