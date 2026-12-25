// The agents' internet access of a server (ADR 0012; spec 2026-12-13-05, "Rotas"), for whoever holds agents.network:
//   GET /api/agent-network                                      → { mode, destinations }
//   PUT /api/agent-network                  { mode, destinations } → the policy as saved
//   GET /api/agent-network/destinations     ?cursor&limit       → { destinations: [{ host, port, bot, person, count, lastAt }], next? }
//   GET /api/bots/:id/network               → { networkAllow } to who may change the bot's list; its owner who may not,
//                                             { restricted } alone. The list is not part of the bot's contract.
// Every change is a line of the Audit log.
import { z } from "zod";

import { readDestinationList } from "../agent-network/destination-list.ts";
import type { DestinationsLog } from "../agent-network/destinations-log.ts";
import type { AgentNetwork } from "../agent-network/policy.ts";
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const DEFAULT_PAGE = 50;

export interface AgentNetworkRouteDeps {
  policy(): AgentNetwork;
  /** Saves it, writes the Audit log line and closes what the old policy opened. */
  save(actor: string, next: AgentNetwork): void;
  destinations: DestinationsLog["list"];
  bot(id: string): (OwnedBot & { networkAllow?: readonly string[] }) | undefined;
  /** Whether this request may change this bot's own list, `agents.network` aside: who manages the bot. */
  manages(auth: RequestAuth, botId: string): boolean;
}

const bodySchema = z.object({ mode: z.enum(["free", "allowlist"]), destinations: z.array(z.string()) }).strict();

export function createAgentNetworkRoutes(deps: AgentNetworkRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    const botList = /^\/api\/bots\/([\w-]+)\/network$/.exec(path)?.[1];
    if (botList) {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      const bot = deps.bot(botList);
      if (!bot) return json(res, 404, { error: "no such bot" });
      res.setHeader("Cache-Control", "no-store");
      if (may(auth, "agents.network") || deps.manages(auth, botList)) return json(res, 200, { networkAllow: [...(bot.networkAllow ?? [])] });
      if (auth.kind === "session" && botOwner(bot) === personKey(auth.session)) return json(res, 200, { restricted: Boolean(bot.networkAllow?.length) });
      return json(res, 403, { ...userError("serverError.agents.permission", { permission: "agents.network" }) });
    }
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
    const next: AgentNetwork = { mode: body.data.mode, destinations: read.list };
    deps.save(actor, next);
    return json(res, 200, next);
  };
}
