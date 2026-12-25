// The agents from outside this server (2026-12-14-28, Q840), for who holds server.manage, signed in:
//   GET    /api/external-agents                    → { agents: [{ id, origin, botId, threadId, name, responsible, pausedReason? }] }
//   GET    /api/external-agents/options?botId      → { people } who may be responsible
//   POST   /api/external-agents     { botId, name, key, responsible } → the agent, in a new conversation of the responsible
//   PATCH  /api/external-agents/:id { responsible }  (also gives one to an agent of the operator's file)
//   DELETE /api/external-agents/:id                  (not the operator's file)
// And for whoever is signed in, their own alone, to reach their mandate without server.manage:
//   GET    /api/automations/external-agents          → { agents: [{ id, name, botId, pausedReason? }] }
// Security invariants: the key only comes in; no answer, error or Audit line repeats it. Every change is in the Audit log.
import { z } from "zod";

import { editorOf } from "../host/automation-authority.ts";
import type { ExternalAgents, ExternalAgentView } from "../host/external-agents.ts";
import { may } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export interface ExternalRuntimeRouteDeps {
  agents: Pick<ExternalAgents, "list" | "register" | "assign" | "revoke">;
  nameOf(key: string): string | null | undefined;
  personId(key: string): string | undefined;
  /** Who may be the responsible: active people with access to the bot. */
  people(botId: string): Array<{ key: string; name: string }>;
  audit(actor: string, event: "agents.external-registered" | "agents.external-responsible" | "agents.external-revoked", details: Record<string, string>): void;
}

const registerSchema = z.strictObject({ botId: z.string(), name: z.string(), key: z.string(), responsible: z.string() });
const assignSchema = z.strictObject({ responsible: z.string() });

/** What the Audit log says of one of them: ids only. */
export const externalAgentDetails = (agent: ExternalAgentView, personId: (key: string) => string | undefined): Record<string, string> =>
  ({ agent: agent.id, bot: agent.botId, ...(agent.responsible ? { responsible: personId(agent.responsible) ?? "" } : {}) });

export function createExternalRuntimeRoutes(deps: ExternalRuntimeRouteDeps): RouteHandler {
  const shown = ({ responsible, pausedReason, ...agent }: ExternalAgentView) => ({
    ...agent, responsible: responsible ? { key: responsible, name: deps.nameOf(responsible) ?? "" } : null, ...(pausedReason ? { pausedReason } : {}),
  });
  const recorded = (agent: ExternalAgentView) => externalAgentDetails(agent, deps.personId);

  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (path === "/api/automations/external-agents") {
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      const person = editorOf(auth)?.person;
      const own = person ? deps.agents.list().filter((agent) => agent.responsible === person) : [];
      res.setHeader("Cache-Control", "no-store");
      return json(res, 200, { agents: own.map(({ id, name, botId, pausedReason }) => ({ id, name, botId, ...(pausedReason ? { pausedReason } : {}) })) });
    }
    const match = /^\/api\/external-agents(?:\/([\w-]+))?$/.exec(path);
    if (!match) return PASS;
    const id = match[1];
    const actor = auth.kind === "session" && !auth.session.token ? auth.session.userId : undefined;
    if (!actor || !may(auth, "server.manage")) return json(res, 403, { ...userError("serverError.agents.permission", { permission: "server.manage" }) });
    res.setHeader("Cache-Control", "no-store");
    const refused = (error: unknown) => {
      const { status, message } = error as Error & { status?: number };
      if (status !== 400 && status !== 404) throw error;
      return json(res, status, { error: message });
    };
    if (method === "GET") {
      if (id === undefined) return json(res, 200, { agents: deps.agents.list().map(shown) });
      if (id !== "options") return json(res, 405, { error: "method not allowed" });
      const botId = url.searchParams.get("botId") ?? "";
      return json(res, 200, { people: deps.people(botId) });
    }
    if (method === "DELETE" && id) {
      const agent = deps.agents.list().find((one) => one.id === id);
      if (!agent) return json(res, 404, { error: "There is no such agent." });
      try {
        deps.agents.revoke(id);
      } catch (error) {
        return refused(error);
      }
      deps.audit(actor, "agents.external-revoked", { agent: id, bot: agent.botId });
      return json(res, 200, { ok: true });
    }
    if (!(method === "POST" && !id) && !(method === "PATCH" && id)) return json(res, 405, { error: "method not allowed" });
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
    const raw = await readBody(req, 20_000);
    try {
      if (!id) {
        const body = registerSchema.safeParse(raw);
        if (!body.success) return json(res, 400, { error: "That is not an agent registration." });
        const { key, ...fields } = body.data;
        const agent = deps.agents.register({ ...fields, token: key });
        deps.audit(actor, "agents.external-registered", recorded(agent));
        return json(res, 201, shown(agent));
      }
      const body = assignSchema.safeParse(raw);
      if (!body.success) return json(res, 400, { error: "Name the responsible." });
      const agent = deps.agents.assign(id, body.data.responsible);
      deps.audit(actor, "agents.external-responsible", recorded(agent));
      return json(res, 200, shown(agent));
    } catch (error) {
      return refused(error);
    }
  };
}
