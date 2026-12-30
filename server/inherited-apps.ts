import { botOwner, type OwnedBot } from "../shared/bot-owner.ts";
import type { ConnectorScopes } from "../shared/connector-scopes.ts";
import type { BotVisibility, ConnectorToolGrant } from "../shared/wire.ts";
import { sameAudience } from "./bot-visibility.ts";
import { hasComputer } from "./connections.ts";
import { audienceOf } from "./unit-audience.ts";

/** What a bot may use of the connected apps: the switch, each app's tools and read or write level, its MCP servers. */
export interface AppGrants {
  composio?: boolean;
  connectorTools?: Record<string, ConnectorToolGrant>;
  connectorScopes?: ConnectorScopes;
  mcpServers?: string[];
}

type Placed = Pick<OwnedBot, "createdBy" | "reportsTo" | "defaultBot"> & { visibility?: BotVisibility; hidden?: boolean };

const GRANTS = ["composio", "connectorTools", "connectorScopes", "mcpServers"] as const;

/** Whether connections are in effect (connections.ts): a new bot then reaches what was granted and copies nothing
 * (2026-12-27-89). Asked of the one switch, so this changes with it. */
export const appsComeByGrant = (reads: Pick<typeof import("./connections.ts"), "hasComputer"> = { hasComputer }): boolean =>
  !reads.hasComputer({ connections: [] });

/** The connected apps a bot a lead creates starts with: a copy of the lead's own grants and levels, never more.
 * Security: only a bot with the lead's owner and exactly the lead's audience (its group's people counted,
 * unit-audience.ts) gets them, so nobody reaches an app
 * through it that they could not reach through the lead; any other starts with connected apps and MCP servers off.
 * On a Team Cloud a grant names an app, never a connection: whose connection a turn uses stays the relay's call. */
export function appsFromCreator(creator: AppGrants & Placed, created: Placed, byGrant = appsComeByGrant()): AppGrants {
  // No list and no switch of its own: a list, even an empty one, would keep out what is granted to it.
  if (byGrant) return {};
  if (botOwner(creator) !== botOwner(created) || !sameAudience(audienceOf(creator), audienceOf(created))) {
    return { composio: false, connectorTools: {}, mcpServers: [] };
  }
  const grants: AppGrants = {};
  for (const key of GRANTS) if (creator[key] !== undefined) Object.assign(grants, { [key]: structuredClone(creator[key]) });
  // What the lead once had is not the new bot's to go back to.
  if (grants.connectorScopes) delete grants.connectorScopes.off;
  // Absent would mean every tool once connected apps are turned on.
  if (grants.composio === false) grants.connectorTools ??= {};
  return grants;
}
