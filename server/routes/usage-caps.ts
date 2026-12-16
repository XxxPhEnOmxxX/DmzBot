// The usage caps as the owner sets them: GET /api/usage/caps answers with the saved caps, what the environment sets
// and each cap's use now; PUT replaces the saved caps. Admin scope only: on a self-hosted server that is its owner.
import { CAP_FIELDS, usageCapsSchema, type CapLimits, type UsageCapsConfig } from "../usage-caps.ts";
import type { UsageCapView } from "../host/usage-cap-gate.ts";
import { schemaIssue } from "../schema.ts";
import { may } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface UsageCapRouteDeps {
  view(): UsageCapView;
  botExists(botId: string): boolean;
  save(caps: UsageCapsConfig): void;
}

/** Zero and empty mean no cap, so neither is kept. */
function setLimits(limits: CapLimits | undefined): CapLimits {
  const kept: CapLimits = {};
  for (const { field } of CAP_FIELDS) {
    const value = limits?.[field];
    if (typeof value === "number" && value > 0) kept[field] = value;
  }
  return kept;
}

export function createUsageCapRoutes(deps: UsageCapRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/usage/caps" || (method !== "GET" && method !== "PUT")) return PASS;
    if (!may(auth, "usage.manage")) return void json(res, 403, userError("serverError.identity.permission", { permission: "usage.manage" }));
    res.setHeader("cache-control", "no-store");
    if (method === "GET") return void json(res, 200, deps.view());
    const parsed = usageCapsSchema.safeParse(await readBody(req, 65_536).catch(() => null));
    // The English keeps the schema's own words; the key gives a client the sentence to show in the person's language.
    if (!parsed.success) return void json(res, 400, { error: schemaIssue(parsed.error, userError("serverError.usageCaps.invalid").error), errorKey: "serverError.usageCaps.invalid" });
    const unknown = Object.keys(parsed.data.bots ?? {}).find((botId) => !deps.botExists(botId));
    if (unknown) return void json(res, 404, userError("serverError.usageCaps.noSuchBot", { bot: unknown }));
    const bots = Object.fromEntries(Object.entries(parsed.data.bots ?? {}).map(([botId, limits]) => [botId, setLimits(limits)] as const).filter(([, limits]) => Object.keys(limits).length));
    deps.save({ stops: parsed.data.stops ?? "unattended", server: setLimits(parsed.data.server), bots });
    json(res, 200, deps.view());
  };
}
