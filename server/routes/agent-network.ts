// The agents' internet access of a server (ADR 0012; spec 2026-12-13-05, "Rotas"), for whoever holds agents.network:
//   GET /api/agent-network                                      → { mode, destinations }
//   PUT /api/agent-network                  { mode, destinations } → the policy as saved
//   GET /api/agent-network/destinations     ?cursor&limit       → { destinations: [{ host, port, bot, person, count, lastAt }], next? }
// Every change is a line of the Audit log.
import { z } from "zod";

import { destinationChange, readDestinationList } from "../agent-network/destination-list.ts";
import type { DestinationsLog } from "../agent-network/destinations-log.ts";
import type { AgentNetwork } from "../agent-network/policy.ts";
import { may } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const DEFAULT_PAGE = 50;

export interface AgentNetworkRouteDeps {
  policy(): AgentNetwork;
  save(next: AgentNetwork): void;
  record(actor: string, event: "agents.network-changed", details: Record<string, string>): void;
  /** The policy changed: what the old one opened is closed. */
  changed(): void;
  destinations: DestinationsLog["list"];
}

const bodySchema = z.object({ mode: z.enum(["free", "allowlist"]), destinations: z.array(z.string()) }).strict();

export function createAgentNetworkRoutes(deps: AgentNetworkRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    const reached = path === "/api/agent-network/destinations";
    if (path !== "/api/agent-network" && !reached) return PASS;
    const actor = auth.kind === "session" && !auth.session.token ? auth.session.userId : undefined;
    if (!actor || !may(auth, "agents.network")) return json(res, 403, { ...userError("serverError.agents.permission", { permission: "agents.network" }) });
    res.setHeader("Cache-Control", "no-store");
    if (reached) {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      const cursor = url.searchParams.get("cursor");
      const limit = Number(url.searchParams.get("limit")) || DEFAULT_PAGE;
      return json(res, 200, await deps.destinations({ ...(cursor ? { cursor } : {}), limit }));
    }
    if (method === "GET") return json(res, 200, deps.policy());
    if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
    const body = bodySchema.safeParse(await readBody(req, 400_000));
    const read = body.success ? readDestinationList(body.data.destinations) : null;
    if (!body.success || !read) return json(res, 400, { error: "send { mode, destinations }" });
    if ("invalid" in read) return json(res, 400, { ...userError("serverError.agents.invalidDestination", { destination: read.invalid }) });
    // Read after the body arrived, so the line says what this save replaced.
    const before = deps.policy();
    const next: AgentNetwork = { mode: body.data.mode, destinations: read.list };
    deps.save(next);
    deps.record(actor, "agents.network-changed", { scope: "server", mode: next.mode, ...destinationChange(before.destinations, next.destinations) });
    deps.changed();
    return json(res, 200, next);
  };
}
