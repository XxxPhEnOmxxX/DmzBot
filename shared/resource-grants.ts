// Who may use a resource of the company (ADR 0025): the key a grant cites a resource by, and whom it is for.

/** A company MCP server by its name, or a connected app of the company by its slug. */
export type ResourceKey = `mcp:${string}` | `app:${string}`;
/** Every bot, those of the future included, one bot, or the bots of one group and of the groups below it. */
export type GrantTarget = "all" | `bot:${string}` | `group:${string}`;

export const mcpResource = (name: string): ResourceKey => `mcp:${name}`;
export const appResource = (slug: string): ResourceKey => `app:${slug}`;
export const botTarget = (botId: string): GrantTarget => `bot:${botId}`;
export const groupTarget = (groupId: string): GrantTarget => `group:${groupId}`;

export const isResourceKey = (value: string): value is ResourceKey => /^(mcp|app):.+$/.test(value);
export const isGrantTarget = (value: string): value is GrantTarget => value === "all" || /^(bot|group):.+$/.test(value);

export interface ResourceGrant {
  resource: ResourceKey;
  target: GrantTarget;
  /** A person's id, "cli" or "system". */
  grantedBy: string;
  grantedAt: number;
}

/** One grant that came or went. A revocation does not mean the bot lost the resource: ask `granted`. */
export interface ResourceGrantChange {
  change: "granted" | "revoked";
  resource: ResourceKey;
  target: GrantTarget;
  reason: "set" | "resource-removed" | "bot-removed";
}

/** What became of taking a grant away. "still-granted-by-all": the bot keeps the resource, because every bot has it. */
export type RevokeResult = "revoked" | "not-granted" | "still-granted-by-all";
