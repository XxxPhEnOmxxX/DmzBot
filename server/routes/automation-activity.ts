// The follow-up of unattended work (ADR 0021, 6): what was refused, waits or was answered, per automation, and the yes or
// no to what waits.
// Security invariants: who can't see the automation gets the answer of one that does not exist; the conversation and what
// is acted on are its responsible's alone; only they answer, once (host/mandate.ts).
import type { FollowUpResult } from "../../shared/automation-follow-up.ts";
import type { AutomationItem } from "../host/automation-authority.ts";
import { followUpCounts } from "../host/automation-followup.ts";
import { mayAnswer } from "../host/pending-tool.ts";
import type { WorkLine } from "../host/automation-log.ts";
import type { MandateHost } from "../host/mandate.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface AutomationActivityRouteDeps {
  item(id: string): AutomationItem | undefined;
  /** Whether this person's Automations list shows it. */
  sees(auth: RequestAuth, id: string): boolean;
  /** Whether this person may answer what it waits for: who sees it, and who answers for one that no list shows. */
  answers(auth: RequestAuth, id: string): boolean;
  /** Whether this person sees it only in summary (ADR 0027). */
  summary(auth: RequestAuth, id: string): boolean;
  /** The results of their own automation that their lists do not show. */
  results(auth: RequestAuth, id: string): FollowUpResult[];
  personOf(auth: RequestAuth): string | undefined;
  events(): readonly WorkLine[];
  mandates: Pick<MandateHost, "pendings" | "answer">;
}

export function createAutomationActivityRoutes(deps: AutomationActivityRouteDeps): RouteHandler {
  const waiting = () => deps.mandates.pendings().filter((one) => one.state === "waiting");
  /** The automation, when this person may know of it. */
  const shown = (auth: RequestAuth, id: string): AutomationItem | undefined => {
    const item = deps.item(id);
    return item && (item.createdBy === deps.personOf(auth) || deps.sees(auth, id)) ? item : undefined;
  };

  return async ({ req, res, path, method, auth, json, readBody }: RouteContext) => {
    if (path === "/api/automations/activity" && method === "GET") {
      const person = deps.personOf(auth), automations: Record<string, { waiting: number; mine: number }> = {};
      for (const one of waiting()) {
        if (!shown(auth, one.subject.id)) continue;
        const counts = automations[one.subject.id] ??= { waiting: 0, mine: 0 };
        counts.waiting++;
        if (person && one.responsible === person) counts.mine++;
      }
      return json(res, 200, { automations });
    }
    const match = path.match(/^\/api\/automations\/([\w-]+)\/(?:activity|pendings\/([\w-]+))$/);
    if (!match || method !== (match[2] ? "POST" : "GET")) return PASS;
    const id = match[1]!, item = shown(auth, id), person = deps.personOf(auth);
    if (!item) return json(res, 404, { error: "no such automation" });
    const own = Boolean(person) && item.createdBy === person;

    if (match[2]) {
      const pending = deps.mandates.pendings().find((one) => one.id === match[2] && one.subject.id === id);
      if (!pending) return json(res, 404, { error: "no such wait" });
      // Still the responsible's, as of now: the automation may have changed hands, or been lost, since the screen read it.
      if (!person || !mayAnswer(pending, item, person) || !deps.answers(auth, id)) return json(res, 403, { error: "Only the person responsible for this automation answers this." });
      const { allow } = (await readBody(req) ?? {}) as { allow?: unknown };
      if (typeof allow !== "boolean") return json(res, 400, { error: "Answer with allow: true or false." });
      return deps.mandates.answer(pending.id, allow, person) ? json(res, 200, { ok: true }) : json(res, 409, { error: "This was already answered, or waited too long." });
    }

    if (!own && deps.summary(auth, id)) {
      return json(res, 200, { summary: true, ...followUpCounts(id, { events: deps.events(), pendings: deps.mandates.pendings() }), events: [], pendings: [] });
    }
    const results = own && deps.sees(auth, id) ? deps.results(auth, id) : [];
    return json(res, 200, {
      ...(results.length ? { runs: results } : {}),
      events: deps.events().filter((one) => one.subject.id === id).sort((a, b) => b.at - a.at).slice(0, 100)
        // Security: the name of a resource taken from the bot is for who could already see it.
        .map(({ threadId, source, ...event }) => ({
          ...event,
          ...(own && threadId ? { threadId } : {}),
          ...(source !== undefined && (event.type !== "resource-revoked" || own || may(auth, "connectors.manage")) ? { source } : {}),
        })),
      pendings: waiting().filter((one) => one.subject.id === id).map((one) => ({
        id: one.id, cls: one.cls, tool: one.tool, ...(own && one.target ? { target: one.target } : {}), reason: one.reason, at: one.at, expiresAt: one.expiresAt,
        mine: Boolean(person) && one.responsible === person,
        ...(person && one.responsible === person && one.page ? { page: one.page } : {}),
      })),
    });
  };
}
