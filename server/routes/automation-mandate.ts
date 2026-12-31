// The person's side of an automation's mandate (ADR 0021): GET and PUT /api/automations/:id/mandate.
// Security invariants: who can't see the automation gets the answer of one that does not exist; only a signed-in person
// writes, and host/mandate.ts takes it from the responsible alone, within their permissions.
import type { Mandate } from "../../shared/mandate.ts";
import type { AutomationItem } from "../host/automation-authority.ts";
import type { MandateHost } from "../host/mandate.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userErrorFields } from "../user-errors.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface AutomationMandateRouteDeps {
  item(id: string): AutomationItem | undefined;
  /** Whether this person's Automations list shows it. */
  sees(auth: RequestAuth, id: string): boolean;
  /** The person key of a signed-in person. */
  /** Whether this person sees it only in summary (ADR 0027): who answers for it, and not what it may do. */
  summary(auth: RequestAuth, id: string): boolean;
  personOf(auth: RequestAuth): string | undefined;
  nameOf(key: string): string | null;
  mandates: Pick<MandateHost, "get" | "able" | "give">;
}

export function createAutomationMandateRoutes(deps: AutomationMandateRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }: RouteContext) => {
    const id = path.match(/^\/api\/automations\/([\w-]+)\/mandate$/)?.[1];
    if (!id || (method !== "GET" && method !== "PUT")) return PASS;
    const item = deps.item(id), person = deps.personOf(auth);
    if (!item || !(item.createdBy === person || deps.sees(auth, id))) return json(res, 404, { error: "no such automation" });
    if (method === "PUT") {
      if (!person) return json(res, 403, { error: "Sign in to give a mandate." });
      try {
        deps.mandates.give(id, await readBody(req) as Mandate, { person, unattended: false, screen: true });
      } catch (error) {
        const { status, name, message } = error as Error & { status?: number };
        if (status === 403) return json(res, 403, { error: message, ...userErrorFields(error) });
        if (name === "ZodError") return json(res, 400, { error: "That is not a mandate." });
        throw error;
      }
    }
    const responsible = { name: item.createdBy ? deps.nameOf(item.createdBy) : null, you: Boolean(person) && item.createdBy === person };
    if (!responsible.you && deps.summary(auth, id)) return json(res, 200, { responsible });
    return json(res, 200, { mandate: deps.mandates.get(id) ?? null, bot: item.botId, responsible, able: deps.mandates.able(id) });
  };
}
