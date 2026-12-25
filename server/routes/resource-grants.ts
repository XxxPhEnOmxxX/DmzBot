// Who may use a resource of the company (ADR 0025): a company MCP server or a connected app of the company, released to
// all bots, some or none, and what one bot gets.
// GET  /api/resource-grants                     every release, by resource
// PUT  /api/resource-grants/:kind/:name         { scope: "all" | "bots" | "none", bots? }
// GET  /api/bots/:id/resources                  what this bot could use and whether it is released to it
import { canonicalToolkitSlug } from "../composio-project.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { mcpServerServes, parseStoredMcpServer } from "../mcp-registry.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { appResource, botTarget, mcpResource, type GrantTarget, type ResourceGrant, type ResourceKey } from "../../shared/resource-grants.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface ResourceGrantRouteDeps {
  grants: Pick<ResourceGrants, "list" | "setTargets" | "granted">;
  /** config.json's `mcpServers`, as stored. */
  mcpServers(): Record<string, unknown>;
  /** The apps the company connected, one connection for everyone's bots; `[]` when apps aren't set up. */
  connectedApps(): Promise<readonly string[]>;
  /** The answer every path to an app asks (company-apps.ts). */
  appReleased(botId: string, slug: string): boolean;
  /** The apps each person connects for themselves: theirs, never released by the company. */
  personApps(): readonly string[];
  bot(id: string): { id: string; name?: string; mcpServers?: readonly string[] | null } | null;
  /** When taking a server back stops the bot's calls. */
  cutTakesEffect(name: string): "now" | "next-turn";
}

export interface ReleaseState {
  all: boolean;
  bots: string[];
}

const MAX_BOTS = 500;

const actorOf = (auth: RequestAuth): string => (auth.kind === "session" ? auth.session.userId : undefined) ?? "cli";

const stateOf = (rows: readonly ResourceGrant[]): ReleaseState => ({
  all: rows.some((row) => row.target === "all"),
  bots: rows.flatMap((row) => (row.target === "all" ? [] : [row.target.slice("bot:".length)])),
});

export function createResourceGrantRoutes(deps: ResourceGrantRouteDeps): RouteHandler {
  const servers = () => Object.entries(deps.mcpServers()).flatMap(([name, raw]) => {
    const parsed = parseStoredMcpServer(name, raw);
    return parsed.ok ? [{ name, server: parsed.server }] : [];
  });
  const companyApps = async () => {
    const personal = new Set(deps.personApps().map(canonicalToolkitSlug));
    return [...new Set((await deps.connectedApps()).map(canonicalToolkitSlug))].filter((slug) => !personal.has(slug));
  };

  /** The resource the company may release, or null: a server a bot keeps for itself is that bot's alone. */
  async function resourceOf(kind: string, name: string): Promise<ResourceKey | null> {
    if (kind === "mcp") return servers().some((each) => each.name === name && !each.server.bot) ? mcpResource(name) : null;
    return (await companyApps()).includes(canonicalToolkitSlug(name)) ? appResource(canonicalToolkitSlug(name)) : null;
  }

  async function set({ auth, req, res, json, readBody }: RouteContext, kind: string, name: string) {
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
      return json(res, 415, { error: "content-type must be application/json" });
    }
    const body = await readBody(req) as { scope?: unknown; bots?: unknown } | null;
    const scope = body?.scope;
    if (scope !== "all" && scope !== "bots" && scope !== "none") return json(res, 400, { error: "scope must be all, bots or none" });
    const ids = scope === "bots" && Array.isArray(body?.bots) ? body.bots : [];
    if (ids.length > MAX_BOTS || !ids.every((id): id is string => typeof id === "string" && deps.bot(id) !== null)) {
      return json(res, 400, userError("serverError.bot.missing"));
    }
    let resource: ResourceKey | null;
    try {
      resource = await resourceOf(kind, name);
    } catch (error) {
      return json(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
    if (!resource) return json(res, 404, { error: `${name} is not a resource of the company` });

    const targets: GrantTarget[] = scope === "all" ? ["all"] : [...new Set(ids)].map(botTarget);
    const before = stateOf(deps.grants.list(resource));
    deps.grants.setTargets(resource, targets, actorOf(auth), { botName: (id) => deps.bot(id)?.name });
    const after = stateOf(deps.grants.list(resource));
    const withdrew = !after.all && (before.all || before.bots.some((id) => !after.bots.includes(id)));
    return json(res, 200, {
      resource, ...after,
      // An app's calls are checked one by one on their way out, so the withdrawal is at once.
      ...(withdrew ? { takesEffect: kind === "mcp" ? deps.cutTakesEffect(name) : "now" } : {}),
    });
  }

  return async (context) => {
    const { res, path, method, json } = context;
    if (method === "GET" && path === "/api/resource-grants") {
      const byResource: Record<string, ResourceGrant[]> = {};
      for (const row of deps.grants.list()) (byResource[row.resource] ??= []).push(row);
      return json(res, 200, { grants: Object.fromEntries(Object.entries(byResource).map(([resource, rows]) => [resource, stateOf(rows)])) });
    }

    const change = /^\/api\/resource-grants\/(mcp|app)\/([\w-]{1,128})$/.exec(path);
    if (method === "PUT" && change) return set(context, change[1]!, change[2]!);

    const ofBot = /^\/api\/bots\/([\w-]+)\/resources$/.exec(path);
    if (method === "GET" && ofBot) {
      const bot = deps.bot(ofBot[1]!);
      if (!bot) return json(res, 404, userError("serverError.bot.missing"));
      // Security: names and this bot's own answer, never the servers' addresses or who else has them.
      const mcp = servers().filter((each) => mcpServerServes(each.server, bot.id)).map(({ name, server }) => ({
        name,
        enabled: server.enabled,
        on: server.enabled && (!bot.mcpServers || bot.mcpServers.includes(name)),
        released: deps.grants.granted(bot.id, mcpResource(name)),
      }));
      // A connector that cannot be read right now leaves the servers standing.
      const apps = await companyApps().catch(() => [] as string[]);
      return json(res, 200, { mcp, apps: apps.map((slug) => ({ slug, released: deps.appReleased(bot.id, slug) })) });
    }
    return PASS;
  };
}
