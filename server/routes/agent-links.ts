// The links between agents, as the web shows them (2026-12-13-14, L5a), to a signed-in person:
//   GET /api/agent-links    → { links }: what of the network this person may see (server/agent-links/view.ts)
// Read only. A link is combined by conversation with one's own agent (ADR 0023): no route creates, invites, accepts,
// approves or changes its terms.
import type { LinkViews } from "../../shared/agent-link-view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export interface AgentLinkRouteDeps {
  /** Null when this request speaks for no person of this installation. */
  views(auth: RequestAuth): Promise<LinkViews | null>;
}

export function createAgentLinkRoutes(deps: AgentLinkRouteDeps): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    if (path !== "/api/agent-links") return PASS;
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    const views = auth.kind === "session" && !auth.session.token ? await deps.views(auth) : null;
    if (!views) return json(res, 403, { error: "forbidden" });
    res.setHeader("Cache-Control", "no-store");
    return json(res, 200, views);
  };
}
