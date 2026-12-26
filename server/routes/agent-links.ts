// The links between agents, as the web shows and configures them (2026-12-13-14, L5a and L5b), to a signed-in person:
//   GET  /api/agent-links                             → { links, settings? }: what of the network they may see
//   PUT  /api/agent-links/settings   { policy?, rounds? }   the installation's two settings, for who administers
//   POST /api/agent-links            { fromGroup, toGroup, allBots?, can?, rounds?, days? }   a link between two groups
//   POST /api/agent-links            { toBot, from: { kind, id }, can?, rounds?, days? }   who may ask a shared bot
//   GET  /api/agent-links/askers/:botId                who its manager may choose for that
//   POST /api/agent-links/:id/{accept,approve,pause,resume,end}
//   POST /api/agent-links/:id/limit  { can?, rounds?, days? }, or { dropFile: { at, name } } on a shared bot's link
//   GET  /api/agent-links/:id/exchange                what was asked and answered, to the two groups' responsibles
//   GET  /api/agent-links/:id/requests                each request's time, asker, state and counts, never its words
// A link between people's agents is combined only by conversation with one's own agent (ADR 0023, Q793): what each
// action may touch is the host's to say (server/agent-links/view.ts), and here every refusal reads the same.
import { z } from "zod";

import type { BotLinkInput, GroupLinkInput, LinkAskers, LinkExchange, LinkLimit, LinkRequest, LinkViews, LinkWebAction } from "../../shared/agent-link-view.ts";
import type { LinkPolicy } from "../../shared/agent-link.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export type LinkSettingsChange = { policy?: LinkPolicy; rounds?: number };

export interface AgentLinkRouteDeps {
  /** Null when this request speaks for no person of this installation. */
  views(auth: RequestAuth): Promise<LinkViews | null>;
  /** False when the web may not do this to this link for this person. */
  act(auth: RequestAuth, linkId: string, action: Exclude<LinkWebAction, "limit">): boolean;
  limit(auth: RequestAuth, linkId: string, change: LinkLimit): boolean;
  create(auth: RequestAuth, input: GroupLinkInput | BotLinkInput): "ok" | "exists" | "forbidden";
  /** Null alike for a bot that is not there, is a person's own or is not this person's to manage. */
  askers(auth: RequestAuth, botId: string): LinkAskers | null;
  /** Null alike for a link that is not there and for one this person may not read. */
  exchange(auth: RequestAuth, linkId: string): LinkExchange[] | null;
  /** Null alike for a link that is not there and for one whose requests this person may not follow. */
  requests(auth: RequestAuth, linkId: string): LinkRequest[] | null;
  /** False when this person does not administer. */
  settings(auth: RequestAuth, change: LinkSettingsChange): boolean;
}

const settingsSchema = z
  .object({ policy: z.enum(["owners", "admin", "nobody"]).optional(), rounds: z.number().int().min(1).max(100).optional() })
  .strict()
  .refine((change) => change.policy !== undefined || change.rounds !== undefined);

const terms = {
  can: z.array(z.enum(["ask", "work", "notify"])).min(1).max(3).optional(),
  rounds: z.number().int().min(1).max(100).optional(),
  days: z.number().int().min(1).max(3650).optional(),
};
const dropFile = z.object({ at: z.number().int().min(0).max(100), name: z.string().min(1).max(255) }).strict().optional();
const limitSchema = z.object({ ...terms, dropFile }).strict().refine((change) => Object.values(change).some((value) => value !== undefined));
const groupId = z.string().min(1).max(64);
const createSchema = z.union([
  z.object({ fromGroup: groupId, toGroup: groupId, allBots: z.boolean().optional(), ...terms }).strict(),
  z.object({ toBot: groupId, from: z.object({ kind: z.enum(["group", "bot", "person"]), id: groupId }).strict(), ...terms }).strict(),
]);

export function createAgentLinkRoutes(deps: AgentLinkRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const one = /^\/api\/agent-links\/([\w-]+)\/(accept|approve|limit|pause|resume|end|exchange|requests)$/.exec(path);
    const all = path === "/api/agent-links", settings = path === "/api/agent-links/settings";
    const asked = /^\/api\/agent-links\/askers\/([\w-]+)$/.exec(path)?.[1];
    if (!all && !settings && !one && !asked) return PASS;
    const id = one?.[1] ?? "", action = one?.[2] as LinkWebAction | "exchange" | "requests" | undefined;
    const reading = action === "exchange" || action === "requests";
    const creating = all && method === "POST";
    if (!creating && method !== (settings ? "PUT" : one && !reading ? "POST" : "GET")) return json(res, 405, { error: "method not allowed" });
    if (auth.kind !== "session" || auth.session.token) return json(res, 403, { error: "forbidden" });
    res.setHeader("Cache-Control", "no-store");
    const forbidden = () => json(res, 403, { error: "forbidden" });
    const done = (yes: boolean) => (yes ? json(res, 200, { ok: true }) : forbidden());
    const sent = async <T,>(schema: z.ZodType<T>, asks: string, then: (body: T) => void) => {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const body = schema.safeParse(await readBody(req, 1_000));
      return body.success ? then(body.data) : json(res, 400, { error: asks });
    };
    if (asked) {
      const askers = deps.askers(auth, asked);
      return askers ? json(res, 200, askers) : forbidden();
    }
    if (action === "exchange") {
      const entries = deps.exchange(auth, id);
      return entries ? json(res, 200, { entries }) : forbidden();
    }
    if (action === "requests") {
      const requests = deps.requests(auth, id);
      return requests ? json(res, 200, { requests }) : forbidden();
    }
    if (action === "limit") return sent(limitSchema, "send { can?, rounds?, days? } or { dropFile: { at, name } }", (change) => done(deps.limit(auth, id, change)));
    if (action) return done(deps.act(auth, id, action));
    if (settings) return sent(settingsSchema, "send { policy?, rounds? }", (change) => done(deps.settings(auth, change)));
    if (creating) {
      return sent(createSchema, "send { fromGroup, toGroup, allBots? } or { toBot, from: { kind, id } }, with can?, rounds?, days?", (input) => {
        const made = deps.create(auth, input);
        return made === "exists" ? json(res, 409, { error: "there is already a link in that direction" }) : done(made === "ok");
      });
    }
    const views = await deps.views(auth);
    return views ? json(res, 200, views) : forbidden();
  };
}
