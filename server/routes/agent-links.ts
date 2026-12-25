// The links between agents, as the web shows and configures them (2026-12-13-14, L5a and L5b), to a signed-in person:
//   GET  /api/agent-links                             → { links, settings? }: what of the network they may see
//   PUT  /api/agent-links/settings   { policy?, rounds? }   the installation's two settings, for who administers
//   POST /api/agent-links/:id/{pause,resume,end}      only a link that asks a shared bot, for who manages it
// A link is combined by conversation with one's own agent (ADR 0023): no route creates, invites, accepts, approves or
// changes its terms, and none touches a link between people's agents (Q793).
import { z } from "zod";

import type { LinkViews, LinkWebAction } from "../../shared/agent-link-view.ts";
import type { LinkPolicy } from "../../shared/agent-link.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export type LinkSettingsChange = { policy?: LinkPolicy; rounds?: number };

export interface AgentLinkRouteDeps {
  /** Null when this request speaks for no person of this installation. */
  views(auth: RequestAuth): Promise<LinkViews | null>;
  /** False when the web may not do this to this link for this person. */
  act(auth: RequestAuth, linkId: string, action: LinkWebAction): boolean;
  /** False when this person does not administer. */
  settings(auth: RequestAuth, change: LinkSettingsChange): boolean;
}

const settingsSchema = z
  .object({ policy: z.enum(["owners", "admin", "nobody"]).optional(), rounds: z.number().int().min(1).max(100).optional() })
  .strict()
  .refine((change) => change.policy !== undefined || change.rounds !== undefined);

export function createAgentLinkRoutes(deps: AgentLinkRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const acted = /^\/api\/agent-links\/([\w-]+)\/(pause|resume|end)$/.exec(path);
    const settings = path === "/api/agent-links/settings";
    if (path !== "/api/agent-links" && !settings && !acted) return PASS;
    if (method !== (settings ? "PUT" : acted ? "POST" : "GET")) return json(res, 405, { error: "method not allowed" });
    if (auth.kind !== "session" || auth.session.token) return json(res, 403, { error: "forbidden" });
    res.setHeader("Cache-Control", "no-store");
    if (acted) return deps.act(auth, acted[1]!, acted[2] as LinkWebAction) ? json(res, 200, { ok: true }) : json(res, 403, { error: "forbidden" });
    if (settings) {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const change = settingsSchema.safeParse(await readBody(req, 1_000));
      if (!change.success) return json(res, 400, { error: "send { policy?, rounds? }" });
      return deps.settings(auth, change.data) ? json(res, 200, { ok: true }) : json(res, 403, { error: "forbidden" });
    }
    const views = await deps.views(auth);
    return views ? json(res, 200, views) : json(res, 403, { error: "forbidden" });
  };
}
