// Who may use a resource of the company (ADR 0025): a company MCP server or a connected app of the company, released to
// all bots, some or none, and what one bot gets.
// GET  /api/resource-grants                     every release, by resource
// PUT  /api/resource-grants/:kind/:name         { scope: "all" | "bots" | "none", bots?, groups? }
//      both say in `through` which bots get a resource by way of a group
// GET  /api/bots/:id/resources                  what this bot could use and whether it is released to it
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createResourceRelease, releaseStateOf, type ResourceRelease, type ResourceReleaseDeps } from "../resource-release.ts";
import { userError } from "../user-errors.ts";
import { mcpResource, type ResourceGrant, type ResourceKey } from "../../shared/resource-grants.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface ResourceGrantRouteDeps extends ResourceReleaseDeps {
  grants: ResourceReleaseDeps["grants"] & Pick<ResourceGrants, "through">;
  /** The answer every path to an app asks (company-apps.ts). */
  appReleased(botId: string, slug: string): boolean;
  bot(id: string): { id: string; name?: string; mcpServers?: readonly string[] | null } | null;
  /** Whether the group exists and is not archived. */
  group(id: string): boolean;
}

const MAX_BOTS = 500;

const actorOf = (auth: RequestAuth): string => (auth.kind === "session" ? auth.session.userId : undefined) ?? "cli";

export type { ReleaseState } from "../resource-release.ts";

/** What one bot could use of the company, and whether it is released to it. Security: names and this bot's own answer,
 * never the servers' addresses or who else has them. */
export function botResources(bot: { id: string; mcpServers?: readonly string[] | null }, { servers, apps, granted, appReleased }: {
  servers: ReturnType<ResourceRelease["servers"]>;
  apps: readonly string[];
  granted: ResourceGrants["granted"];
  appReleased(botId: string, slug: string): boolean;
}) {
  const mcp = servers.filter((each) => mcpServerServes(each.server, bot.id)).map(({ name, server }) => ({
    name,
    enabled: server.enabled,
    on: server.enabled && (!bot.mcpServers || bot.mcpServers.includes(name)),
    released: granted(bot.id, mcpResource(name)),
  }));
  return { mcp, apps: apps.map((slug) => ({ slug, released: appReleased(bot.id, slug) })) };
}

export function createResourceGrantRoutes(deps: ResourceGrantRouteDeps): RouteHandler {
  const release = createResourceRelease(deps);
  const { servers, companyApps, resourceOf } = release;

  const through = (resource: ResourceKey, state: { groups?: string[] }) => (state.groups ? { through: deps.grants.through(resource) } : {});

  async function set({ auth, req, res, json, readBody }: RouteContext, kind: string, name: string) {
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
      return json(res, 415, { error: "content-type must be application/json" });
    }
    const body = await readBody(req) as { scope?: unknown; bots?: unknown; groups?: unknown } | null;
    const scope = body?.scope;
    if (scope !== "all" && scope !== "bots" && scope !== "none") return json(res, 400, { error: "scope must be all, bots or none" });
    const ids = scope === "bots" && Array.isArray(body?.bots) ? body.bots : [];
    if (ids.length > MAX_BOTS || !ids.every((id): id is string => typeof id === "string" && deps.bot(id) !== null)) {
      return json(res, 400, userError("serverError.bot.missing"));
    }
    const groups = scope === "bots" ? body?.groups : [];
    if (groups !== undefined && (!Array.isArray(groups) || groups.length > MAX_BOTS || !groups.every((id): id is string => typeof id === "string" && deps.group(id)))) {
      return json(res, 400, { error: "there is no such group" });
    }
    let resource: ResourceKey | null;
    try {
      resource = await resourceOf(kind, name);
    } catch (error) {
      return json(res, 502, { error: error instanceof Error ? error.message : String(error) });
    }
    if (!resource) return json(res, 404, { error: `${name} is not a resource of the company` });

    const after = release.set(resource, scope === "all" ? "all" : ids, actorOf(auth), groups);
    return json(res, 200, { resource, ...after, ...through(resource, after) });
  }

  return async (context) => {
    const { res, path, method, json } = context;
    if (method === "GET" && path === "/api/resource-grants") {
      const byResource: Record<string, ResourceGrant[]> = {};
      for (const row of deps.grants.list()) (byResource[row.resource] ??= []).push(row);
      return json(res, 200, { grants: Object.fromEntries(Object.entries(byResource).map(([resource, rows]) => {
        const state = releaseStateOf(rows);
        return [resource, { ...state, ...through(resource as ResourceKey, state) }];
      })) });
    }

    const change = /^\/api\/resource-grants\/(mcp|app)\/([\w-]{1,128})$/.exec(path);
    if (method === "PUT" && change) return set(context, change[1]!, change[2]!);

    const ofBot = /^\/api\/bots\/([\w-]+)\/resources$/.exec(path);
    if (method === "GET" && ofBot) {
      const bot = deps.bot(ofBot[1]!);
      if (!bot) return json(res, 404, userError("serverError.bot.missing"));
      // A connector that cannot be read right now leaves the servers standing.
      return json(res, 200, botResources(bot, { servers: servers(), apps: await companyApps().catch(() => [] as string[]), granted: deps.grants.granted, appReleased: deps.appReleased }));
    }
    return PASS;
  };
}
