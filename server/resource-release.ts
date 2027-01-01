// What the company may release to bots (ADR 0025) and the choosing of who has it, for the screen's route and for the
// mcp_server tool.
import { canonicalToolkitSlug } from "./composio-project.ts";
import type { ResourceGrants } from "./identity/resource-grants.ts";
import { parseStoredMcpServer } from "./mcp-registry.ts";
import { appResource, botTarget, groupTarget, mcpResource, type GrantTarget, type ResourceGrant, type ResourceKey } from "../shared/resource-grants.ts";

export interface ResourceReleaseDeps {
  grants: Pick<ResourceGrants, "list" | "setTargets" | "granted">;
  /** config.json's `mcpServers`, as stored. */
  mcpServers(): Record<string, unknown>;
  /** The apps the company connected, one connection for everyone's bots; `[]` when apps aren't set up. */
  connectedApps(): Promise<readonly string[]>;
  /** The apps each person connects for themselves: theirs, never released by the company. */
  personApps(): readonly string[];
  bot(id: string): { id: string; name?: string } | null;
  /** When taking a server back stops the bot's calls. */
  cutTakesEffect(name: string): "now" | "next-turn";
}

export interface ReleaseState {
  all: boolean;
  bots: string[];
  /** The groups it is released to; absent when none. */
  groups?: string[];
}

const idsOf = (rows: readonly ResourceGrant[], kind: "bot:" | "group:") => rows.flatMap((row) => (row.target.startsWith(kind) ? [row.target.slice(kind.length)] : []));

export const releaseStateOf = (rows: readonly ResourceGrant[]): ReleaseState => {
  const groups = idsOf(rows, "group:");
  return { all: rows.some((row) => row.target === "all"), bots: idsOf(rows, "bot:"), ...(groups.length ? { groups } : {}) };
};

export function createResourceRelease(deps: ResourceReleaseDeps) {
  const servers = () => Object.entries(deps.mcpServers()).flatMap(([name, raw]) => {
    const parsed = parseStoredMcpServer(name, raw);
    return parsed.ok ? [{ name, server: parsed.server }] : [];
  });
  const companyApps = async () => {
    const personal = new Set(deps.personApps().map(canonicalToolkitSlug));
    return [...new Set((await deps.connectedApps()).map(canonicalToolkitSlug))].filter((slug) => !personal.has(slug));
  };
  const state = (resource: ResourceKey) => releaseStateOf(deps.grants.list(resource));

  /** When taking it back stops the calls: an app's are checked one by one on their way out, so at once. */
  const takesEffect = (resource: ResourceKey) => (resource.startsWith("mcp:") ? deps.cutTakesEffect(resource.slice("mcp:".length)) : "now" as const);

  return {
    takesEffect,
    servers,
    companyApps,
    state,
    /** The resource the company may release, or null: a server a bot keeps for itself is that bot's alone. */
    async resourceOf(kind: string, name: string): Promise<ResourceKey | null> {
      if (kind === "mcp") return servers().some((each) => each.name === name && !each.server.bot) ? mcpResource(name) : null;
      return (await companyApps()).includes(canonicalToolkitSlug(name)) ? appResource(canonicalToolkitSlug(name)) : null;
    },
    /** Makes `bots` ("all", or ids) and `groups` the ones that have it; with no `groups` named, the groups stay.
     * `takesEffect`: only when some bot or group lost it. */
    set(resource: ResourceKey, bots: "all" | readonly string[], actor: string, groups?: readonly string[]): ReleaseState & { takesEffect?: "now" | "next-turn" } {
      const before = state(resource);
      const targets: GrantTarget[] = bots === "all" ? ["all"]
        : [...[...new Set(bots)].map(botTarget), ...[...new Set(groups ?? before.groups)].map(groupTarget)];
      deps.grants.setTargets(resource, targets, actor, { botName: (id) => deps.bot(id)?.name });
      const after = state(resource);
      const withdrew = !after.all && (before.all || before.bots.some((id) => !after.bots.includes(id)) || Boolean(before.groups?.some((id) => !after.groups?.includes(id))));
      return { ...after, ...(withdrew ? { takesEffect: takesEffect(resource) } : {}) };
    },
  };
}

export type ResourceRelease = ReturnType<typeof createResourceRelease>;
