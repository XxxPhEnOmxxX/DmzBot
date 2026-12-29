// GET /api/bots/<id>/operators → who operates the bot, to whoever uses it (ADR 0034). PUT { operators: [key] } sets the
// list whole, for who manages the bot or answers for its group, themselves included. Whoever may not is told the bot is
// not there. `seen`, the keys it was made over, refuses the change with 409 once they are others. No bot's tool reaches the change: it takes a person's own session, never a script token or a turn.
import { z } from "zod";

import { isOperatorKey, MAX_OPERATORS, type BotOperatorsView, type OperatorKey, type OperatorView } from "../../shared/bot-operators.ts";
import type { SetOperatorsResult } from "../identity/bot-operators.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

const ONE_BOT = /^\/api\/bots\/([\w-]{1,128})\/operators$/;
const keys = z.array(z.custom<OperatorKey>(isOperatorKey)).max(MAX_OPERATORS);
const bodySchema = z.object({ operators: keys, seen: keys.optional() }).strict();

const sameKeys = (one: readonly OperatorKey[], other: readonly OperatorKey[]) => new Set(one).size === new Set(other).size && one.every((key) => other.includes(key));

export interface BotOperatorsRouteDeps {
  /** `features.singleLine`: with it off nothing of this is there, and nothing changes for who uses the bots. */
  on(): boolean;
  bot(botId: string): { name: string; personal: boolean } | null;
  /** Whether this request's sender has the bot at any level, or manages it. */
  sees(auth: RequestAuth, botId: string): boolean;
  manages(auth: RequestAuth, botId: string): boolean;
  /** The identity id of the person behind a session. */
  personId(auth: RequestAuth): string | null;
  operators: { list(botId: string): { key: OperatorKey; active: boolean }[]; setOperators(botId: string, next: readonly OperatorKey[], by: string): SetOperatorsResult };
  nameOf(who: OperatorKey): string | null;
  /** The bots an active link lets ask this one. */
  connectedBots(botId: string): { id: string; name: string }[];
}

export function createBotOperatorsRoutes(deps: BotOperatorsRouteDeps): RouteHandler {
  const viewOf = (botId: string, mayChange: boolean): BotOperatorsView => {
    const operators = deps.operators.list(botId).filter((one) => one.active || mayChange)
      .map(({ key, active }): OperatorView => ({ key, name: deps.nameOf(key) ?? "", ...(active ? {} : { inactive: true as const }) }));
    return { operators, mayChange, ...(mayChange ? { connectable: deps.connectedBots(botId) } : {}) };
  };
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const botId = ONE_BOT.exec(path)?.[1];
    if (!botId || (method !== "GET" && method !== "PUT")) return PASS;
    const missing = () => json(res, 404, userError("serverError.bot.missing"));
    const ownSession = () => auth.kind === "session" && !auth.session.token;
    const mayChange = () => ownSession() && deps.manages(auth, botId);
    const bot = deps.on() ? deps.bot(botId) : null;
    if (!bot || !(deps.sees(auth, botId) || mayChange()) || (method === "PUT" && !mayChange())) return missing();
    if (bot.personal) return json(res, 409, userError("serverError.operators.personal", { bot: bot.name }));
    if (method === "GET") return json(res, 200, viewOf(botId, mayChange()));
    const body = bodySchema.safeParse(await readBody(req));
    if (!body.success) return json(res, 400, userError("serverError.operators.invalid"));
    // Asked again: the profile, the group or the bot may have changed while the body arrived.
    const by = deps.personId(auth);
    if (by === null || !mayChange()) return missing();
    // Security: the list goes whole, so one made over another list would give back what someone else took away since.
    if (body.data.seen && !sameKeys(body.data.seen, deps.operators.list(botId).map(({ key }) => key))) return json(res, 409, userError("serverError.operators.changedSince"));
    const done = deps.operators.setOperators(botId, body.data.operators, by);
    if (!done.ok) {
      if (done.reason === "no-bot") return missing();
      if (done.reason === "personal") return json(res, 409, userError("serverError.operators.personal", { bot: bot.name }));
      return json(res, 400, userError(done.who.startsWith("bot:") ? "serverError.operators.notConnected" : "serverError.operators.notActive"));
    }
    return json(res, 200, viewOf(botId, mayChange()));
  };
}
