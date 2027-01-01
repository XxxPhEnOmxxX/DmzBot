// GET /api/demands/mine → what the person asked for or owes. GET /api/bots/<id>/demands and /api/org/units/<id>/demands
// → those of a bot and of a group (ADR 0036). These three: ?page=, and ?closed=1 for what ended.
// GET /api/bots/<id>/demands/counts?since= → how many, how long and at what cost, by kind and by where each stands: for whom
// the counts of its lines are (routes/work-lines.ts), and with no title.
// GET /api/demands/<id> → one. POST /api/demands → makes one. POST /api/demands/<id>/actions {action, version, …} → changes one.
// Security: each answers for itself who reads (demands/view.ts) and who changes (demands/commands.ts), to a person's own
// session and never to a script token or a turn. What is not theirs to know of is not there.
import { z } from "zod";

import { DEMAND_LIMITS, DEMAND_LINK_KINDS, DEMAND_OWERS, type Demand, type DemandReply, type DemandsPage } from "../../shared/demands.ts";
import type { DemandCommand, DemandCommands, DemandRefusal } from "../demands/commands.ts";
import type { DemandCountsOf } from "../demands/counts.ts";
import { CLOSED_KEPT_MS } from "../demands/store.ts";
import type { DemandScope, DemandView } from "../demands/view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userError, type UserErrorKey } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

const ONE = /^\/api\/demands(?:\/([\w-]{1,128})(?:\/(actions))?)?$/;
const OF_BOT = /^\/api\/bots\/([\w-]{1,128})\/demands(?:\/(counts))?$/, OF_UNIT = /^\/api\/org\/units\/([\w-]{1,128})\/demands$/;

const id = z.string().min(1).max(128), time = z.number().int().nonnegative(), text = z.string().max(4_000);
const FIELDS = { need: text.optional(), owes: z.enum(DEMAND_OWERS).optional(), checkAt: time.optional(), urgent: z.boolean().optional() };
const NEW = z.object({ title: text, bot: id.optional(), unit: id.optional(), dueAt: time.optional(), ...FIELDS }).strict();
const version = z.number().int().positive();
const ACTION = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update"), version, title: text.optional(), dueAt: time.nullable().optional(), ...FIELDS }).strict(),
  z.object({ action: z.literal("assign"), version, to: id }).strict(),
  z.object({ action: z.literal("link"), version, to: id, kind: z.enum(DEMAND_LINK_KINDS) }).strict(),
  z.object({ action: z.literal("answer"), version, text: z.string().max(DEMAND_LIMITS.answer) }).strict(),
  z.object({ action: z.literal("authorize"), version, answer: z.enum(["yes", "no"]), ask: id }).strict(),
  z.object({ action: z.literal("close"), version, evidence: text.optional() }).strict(),
  ...(["cancel", "reopen", "undo"] as const).map((action) => z.object({ action: z.literal(action), version }).strict()),
]);

const SINCE = z.object({ since: z.coerce.number().int().min(0).max(8.64e15).optional() });

const REFUSED = {
  missing: [404, "serverError.demands.missing"], "not-yours": [403, "serverError.demands.notYours"], changed: [409, "serverError.demands.changed"], closed: [409, "serverError.demands.closed"],
  open: [409, "serverError.demands.open"], working: [409, "serverError.demands.working"], "not-waiting": [409, "serverError.demands.notWaiting"], cycle: [409, "serverError.demands.cycle"],
  unreachable: [409, "serverError.demands.unreachable"], "no-person": [400, "serverError.demands.noPerson"], nothing: [409, "serverError.demands.nothing"], bad: [400, "serverError.demands.bad"],
  // A bot is refused this, never a person on screen.
  "asked-to-stop": [403, "serverError.demands.notYours"],
} as const satisfies Record<DemandRefusal, readonly [number, UserErrorKey]>;

export interface DemandsRouteDeps extends Pick<DemandCommands, "runDemand" | "may"> {
  /** `features.singleLine`: with it off nothing of this is there. */
  on(): boolean;
  /** The key of the active person behind a session. */
  person(auth: RequestAuth): string | null;
  view: Pick<DemandView, "open" | "boardOf">;
  get(id: string): Demand | undefined;
  /** `sees`: whether the counts of this bot are for who asks. */
  counts: { sees(auth: RequestAuth, botId: string): boolean; countsOf: DemandCountsOf };
}

export function createDemandsRoutes(deps: DemandsRouteDeps): RouteHandler {
  return async ({ req, res, path, url, method, auth, json, readBody }) => {
    const [, bot, counts] = OF_BOT.exec(path) ?? [], unit = OF_UNIT.exec(path)?.[1], one = ONE.exec(path), [, named, actions] = one ?? [];
    if (!(bot || unit || one) || method !== (one && (named === undefined || actions) ? "POST" : "GET")) return PASS;
    const refuse = (why: DemandRefusal) => { const [status, key] = REFUSED[why]; return json(res, status, userError(key)); };
    const person = auth.kind === "session" && !auth.session.token ? deps.person(auth) : null;
    if (person === null || !deps.on()) return refuse("missing");
    const who = { person };
    const reply = (of: string): DemandReply => {
      const opened = deps.view.open(who, of), demand = opened && deps.get(of);
      return { demand: opened, can: demand ? deps.may(who, demand) : [] };
    };
    const run = (command: DemandCommand) => { const done = deps.runDemand(who, command); return done.ok ? json(res, 200, reply(done.demand.id)) : refuse(done.refused); };

    if (bot && counts) {
      if (!deps.counts.sees(auth, bot)) return refuse("missing");
      const asked = SINCE.safeParse(Object.fromEntries(url.searchParams));
      if (!asked.success) return json(res, 400, userError("serverError.lines.badWindow"));
      // No further back than what ended is kept, or the cost would be of more work than the counts.
      return json(res, 200, deps.counts.countsOf(bot, Math.max(asked.data.since ?? 0, Date.now() - CLOSED_KEPT_MS)));
    }
    if (method === "GET") {
      if (named !== undefined && named !== "mine") { const found = reply(named); return found.demand ? json(res, 200, found) : refuse("missing"); }
      const scope: DemandScope = bot ? { kind: "bot", id: bot } : unit ? { kind: "unit", id: unit } : { kind: "me" };
      const page = Math.min(Math.max(0, Math.trunc(Number(url.searchParams.get("page") ?? 0)) || 0), 1_000_000);
      const board: DemandsPage | null = deps.view.boardOf(who, scope, page, url.searchParams.get("closed") === "1");
      return board ? json(res, 200, board) : refuse("missing");
    }
    const body = await readBody(req);
    if (named === undefined) { const made = NEW.safeParse(body); return made.success ? run({ do: "create", ...made.data }) : refuse("bad"); }
    const parsed = ACTION.safeParse(body);
    if (!parsed.success) return refuse("bad");
    const { action, ...rest } = parsed.data;
    return run({ do: action, id: named, ...rest } as DemandCommand);
  };
}
