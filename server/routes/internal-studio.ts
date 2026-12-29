// What the tool `studio` calls (2026-12-27-91), for the person a bot's turn acts for:
//   GET  /api/internal/studio?look=<ids or words>   → what is found, or the shape of the structure without it
//   POST /api/internal/studio  { reason, operations, callId? } → StudioDone
// A refusal says its `code`, and `candidates` when a name was sent in place of an id. Security: who may do what, and what
// may be said in this conversation, is studio/requests.ts; a turn nobody began is refused and its responsible told.
import type { UserError } from "../user-errors.ts";
import { StudioToolRefusal, type StudioDone, type StudioRequests, type StudioTurn } from "../studio/requests.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

export interface InternalStudioDeps {
  requests: Pick<StudioRequests, "look" | "submit">;
  turn(): StudioTurn;
  /** The internal block's own reader: the request is read once. */
  readBody(): Promise<unknown>;
  /** Why this conversation is closed to the structure, whoever is in it (server/host/line-writes.ts). */
  closed(): UserError | null;
  /** Records the refusal and tells the responsible (server/host/agent-denials.ts). */
  deny(): void;
  decided(turn: StudioTurn, done: StudioDone): void;
}

export function createInternalStudioRoutes({ requests, turn, readBody, closed, deny, decided }: InternalStudioDeps): RouteHandler {
  return async ({ res, path, method, url, json }: RouteContext) => {
    if (path !== "/api/internal/studio" || (method !== "GET" && method !== "POST")) return PASS;
    const refused = closed();
    if (refused) return void json(res, 403, refused);
    try {
      if (method === "GET") return void json(res, 200, await requests.look(turn(), url.searchParams.get("look") ?? undefined));
      const { fromBotId: _bot, fromThreadId: _thread, callId, ...asked } = Object(await readBody()) as Record<string, unknown>;
      const now = { ...turn(), ...(typeof callId === "string" && callId ? { callId: callId.slice(0, 200) } : {}) };
      const done = await requests.submit(now, asked);
      decided(now, done);
      return void json(res, 201, done);
    } catch (error) {
      if (!(error instanceof StudioToolRefusal)) throw error;
      if (error.code === "nobody") deny();
      return void json(res, error.status, { error: error.message, code: error.code, ...(error.candidates ? { candidates: error.candidates } : {}) });
    }
  };
}
