// The card of what a bot asked to have connected (host/connection-asks.ts), for a signed-in person in their own browser:
//   GET  /api/bots/:id/connection-requests/:item  → ConnectionAskView, as this person may see it now
//   POST /api/bots/:id/connection-requests/:item  { answer: "connect", mark } | { answer: "later" } → the view after it;
//   GET  /api/bots/:id/connections → BotConnectionsView (host/bot-connections.ts)
//        409 with the view as it is now when what was shown changed, 403 for who may not connect it
// Security: a script token, a bot's turn and a messenger's button are no person's session, and are refused.
import { z } from "zod";

import type { createBotConnections } from "../host/bot-connections.ts";
import type { ConnectionAsks } from "../host/connection-asks.ts";
import { ConnectionAskRefusal } from "../host/connection-asks.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import { StudioRefusal } from "../studio/apply.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export interface ConnectionAskRouteDeps {
  asks: Pick<ConnectionAsks, "view" | "answer">;
  connections: ReturnType<typeof createBotConnections>;
  viewer(auth: Extract<RequestAuth, { kind: "session" }>): StudioViewer;
  language(person: string): string | undefined;
}

const PATH = /^\/api\/bots\/([\w-]+)\/connection-requests\/([^/]{1,600})$/;
const answerBody = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("connect"), mark: z.string().max(128).optional() }).strict(),
  z.object({ answer: z.literal("later") }).strict(),
]);
const decoded = (text: string): string | null => { try { return decodeURIComponent(text); } catch { return null; } };

const LIST = /^\/api\/bots\/([\w-]+)\/connections$/;

export function createConnectionAskRoutes({ asks, connections, viewer, language }: ConnectionAskRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const [, botId, raw] = PATH.exec(path) ?? [];
    const listed = method === "GET" ? LIST.exec(path)?.[1] : undefined;
    if (!listed && (!botId || !raw || (method !== "GET" && method !== "POST"))) return PASS;
    if (auth.kind !== "session" || auth.session.token || !auth.session.userId) return json(res, 403, userError("serverError.identity.forbidden"));
    const who = viewer(auth), item = decoded(raw ?? "") ?? "";
    try {
      if (method === "GET") {
        res.setHeader("Cache-Control", "private, no-store");
        return json(res, 200, listed ? connections(who, listed) : await asks.view(who, botId!, item));
      }
      const body = answerBody.safeParse(await readBody(req, 2_048));
      if (!body.success) return json(res, 400, userError("serverError.identity.invalid"));
      return json(res, 200, await asks.answer(who, botId!, item, body.data));
    } catch (error) {
      if (!(error instanceof StudioRefusal)) throw error;
      return json(res, error.status, { code: error.code, error: serverLine(language(who.person), error.line, error.params), ...(error instanceof ConnectionAskRefusal && error.view ? { view: error.view } : {}) });
    }
  };
}
