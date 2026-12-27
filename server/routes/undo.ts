// POST /api/threads/:id/undo, body { requestId }: authorized exactly like answering that card in that thread.
import type { ServerResponse } from "node:http";
import { NO_SUCH_CONVERSATION } from "../host/team-private.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface UndoRouteDeps {
  refusal(auth: RequestAuth, threadId: string, requestId: string): string | null;
  /** An operator's undo of what the review learned in a line of work (host/line-undo.ts). True: it answered. */
  line?(auth: RequestAuth, res: ServerResponse, threadId: string, requestId: string): Promise<boolean>;
  /** Whether what they may not undo there is told as a conversation that is not there. */
  masks?(auth: RequestAuth, threadId: string): boolean;
  undo(auth: RequestAuth, res: ServerResponse, threadId: string, requestId: string): void | Promise<void>;
}

export function createUndoRoutes(deps: UndoRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const m = path.match(/^\/api\/threads\/([\w-]+)\/undo$/);
    if (!m || method !== "POST") return PASS;
    const threadId = m[1]!;
    const body = await readBody(req);
    const requestId = typeof body?.requestId === "string" ? body.requestId : "";
    if (!requestId) return json(res, 400, { error: "requestId is required" });
    if (await deps.line?.(auth, res, threadId, requestId)) return;
    const refusal = deps.refusal(auth, threadId, requestId);
    if (refusal) return deps.masks?.(auth, threadId) ? json(res, 404, { error: NO_SUCH_CONVERSATION }) : json(res, 403, { error: refusal });
    await deps.undo(auth, res, threadId, requestId);
  };
}
