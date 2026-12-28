// The yes of an automation's author to words a messenger or something outside wrote into it (ADR 0021, amendment
// 2026-12-27-84): POST /api/automations/:id/confirm, body { seen }. Until then it runs with nothing administrative.
// Security invariants: who can't see the automation gets the answer of one that does not exist; only its author confirms,
// from a signed-in session, and only the words they read: `seen` is the `updatedAt` (an entry channel's `revision`) shown.
import type { RequestAuth } from "../request-auth.ts";
import type { AutomationItem } from "../host/automation-authority.ts";
import { userError, userErrorFields } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface AutomationConfirmDeps {
  item(id: string): AutomationItem | undefined;
  sees(auth: RequestAuth, id: string): boolean;
  personOf(auth: RequestAuth): string | undefined;
  /** Throws with a status when it is not that person's, or no longer what they read. */
  confirm(id: string, seen: number, person: string): unknown;
}

export function createAutomationConfirmRoutes(deps: AutomationConfirmDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const id = method === "POST" ? path.match(/^\/api\/automations\/([\w-]+)\/confirm$/)?.[1] : undefined;
    if (!id) return PASS;
    const item = deps.item(id), person = deps.personOf(auth);
    if (!item || !(item.createdBy === person || deps.sees(auth, id))) return json(res, 404, userError("serverError.automation.gone"));
    if (!person || item.createdBy !== person) return json(res, 403, userError("serverError.automation.confirmAuthor"));
    const { seen } = Object(await readBody(req)) as { seen?: unknown };
    if (!Number.isSafeInteger(seen)) return json(res, 400, userError("serverError.automation.confirmVersion"));
    try { await deps.confirm(id, seen as number, person); } catch (error) {
      const { status, message } = error as Error & { status?: number };
      if (status === undefined || status >= 500) throw error;
      return json(res, status, { error: message, ...userErrorFields(error) });
    }
    return json(res, 200, { ok: true });
  };
}
