// Who a bot reports to, its owner. In server mode PUT /api/bots/<id>/reports-to {person} hands one bot on, for its owner
// now or whoever manages bots, and PUT /api/team/reports-to {botIds, person} many at once, for whoever manages bots; the
// person is a key, and must have an active account. GET /api/team/people lists the directory: each active person's key,
// name, address and whether they are here, to anyone signed in, and to who manages bots also which of them do.
// Security: these are client-scoped, so the checks here are the gate. Off server mode they answer 400, and a picture 404.
import type { AdminActionRow } from "../admin-activity.ts";
import { z } from "zod";

import { isPersonKey } from "../../shared/bot-access.ts";
import type { PersonPresence } from "../../shared/team-presence.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { setReportsTo } from "../bot-owners.ts";
import { sameAudience } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { BotRecord, Store } from "../store.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export const TEAM_PEOPLE_PATH = "/api/team/people";
export const TEAM_REPORTS_TO_PATH = "/api/team/reports-to";
const ONE_BOT = /^\/api\/bots\/([\w-]{1,128})\/reports-to$/;
const PICTURE = /^\/api\/team\/people\/(p_[\w-]{22})\/picture$/;

const serverOwnerBody = z.object({ person: z.string().trim().min(1).max(254) }).strict();
const serverBulkBody = serverOwnerBody.extend({ botIds: z.array(z.string().min(1).max(128)).min(1).max(200) }).strict();

export interface TeamOwnerRouteDeps {
  /** Server mode only. */
  directory?: Pick<PeopleDirectory, "active" | "isActive" | "nameOf" | "managersOfBots"> | null;
  store: Pick<Store, "bots" | "bot" | "patchBot">;
  /** Whether the session may see this bot at all. */
  sees(auth: RequestAuth, botId: string): boolean;
  publicBot(bot: BotRecord): unknown;
  /** Settings → Activity: who a bot reports to decides who edits it. */
  record?(auth: RequestAuth, row: Omit<AdminActionRow, "at" | "actor">): void;
  /** Server mode: who sees this bot changed with its owner. */
  audienceMoved?(bot: BotRecord): void;
  /** Whether a member is here now (docs/team-cloud.md "Who is here"). */
  presence?(email: string): PersonPresence;
}

export function createTeamOwnerRoutes(deps: TeamOwnerRouteDeps): RouteHandler {
  const recordOwner = (auth: RequestAuth, bot: BotRecord, previous: string | null | undefined) => {
    const now = botOwner(bot);
    if ((previous ?? null) === (now ?? null)) return;
    deps.record?.(auth, { category: "bot", action: "owner.update", target: { kind: "bot", id: bot.id, name: bot.name }, before: { owner: previous ?? null }, after: { owner: now ?? null } });
  };
  /** A bot's owner as server mode knows one: an address an older version recorded names nobody. */
  const serverOwner = (bot: BotRecord): string | null => { const owner = botOwner(bot); return owner && isPersonKey(owner) ? owner : null; };
  const handOn = (auth: RequestAuth, directory: NonNullable<TeamOwnerRouteDeps["directory"]>, ids: string[], person: string):
    { ok: true; bots: BotRecord[] } | { ok: false; status: number; body: Record<string, unknown> } => {
    if (!directory.isActive(person)) return { ok: false, status: 400, body: userError("serverError.owner.inactive") };
    const before = new Map(ids.map((id) => { const bot = deps.store.bot(id); return [id, bot && { owner: serverOwner(bot), visibility: bot.visibility }]; }));
    const changed = setReportsTo(deps.store, ids, person);
    if (!changed.ok) {
      return changed.reason === "chief-conflict" ? { ok: false, status: 409, body: userError("serverError.owner.chiefConflict", { name: directory.nameOf(person) ?? "" }) }
        : { ok: false, status: 404, body: userError("serverError.owner.unavailable") };
    }
    for (const bot of changed.bots) {
      const was = before.get(bot.id)!;
      recordOwner(auth, bot, was.owner);
      if (!sameAudience(was.visibility, bot.visibility)) deps.audienceMoved?.(bot);
    }
    return changed;
  };
  const onServer = async ({ req, res, auth, json, readBody }: RouteContext, directory: NonNullable<TeamOwnerRouteDeps["directory"]>, botId: string | null) => {
    const { store } = deps;
    if (botId === null) {
      if (!may(auth, "bots.manage")) return json(res, 403, userError("serverError.owner.notAllowed"));
      const parsed = serverBulkBody.safeParse(await readBody(req));
      if (!parsed.success) return json(res, 400, { error: "Send botIds and the key of a person." });
      // Security invariant: a bot the caller cannot see is unavailable exactly as an id no bot has.
      if (parsed.data.botIds.some((id) => !store.bot(id) || !deps.sees(auth, id))) return json(res, 404, userError("serverError.owner.unavailable"));
      const changed = handOn(auth, directory, [...new Set(parsed.data.botIds)].filter((id) => !store.bot(id)?.defaultBot?.person), parsed.data.person);
      return changed.ok ? json(res, 200, { bots: changed.bots.map((bot) => deps.publicBot(bot)) }) : json(res, changed.status, changed.body);
    }
    const body = await readBody(req);
    const bot = store.bot(botId);
    if (!bot || !deps.sees(auth, bot.id)) return json(res, 404, userError("serverError.bot.missing"));
    const parsed = serverOwnerBody.safeParse(body);
    if (!parsed.success) return json(res, 400, { error: "Send the key of the person who will own it." });
    if (bot.defaultBot?.person) return json(res, 409, userError("serverError.owner.personal", { bot: bot.name, name: directory.nameOf(bot.defaultBot.person) ?? "" }));
    const self = auth.kind === "session" ? personKey(auth.session) : null;
    // Asked here, after the body: who managed bots when it began may not now.
    if (!may(auth, "bots.manage") && (self === null || serverOwner(bot) !== self)) return json(res, 403, userError("serverError.owner.notAllowed"));
    const changed = handOn(auth, directory, [bot.id], parsed.data.person);
    return changed.ok ? json(res, 200, { bot: deps.publicBot(changed.bots[0]!) }) : json(res, changed.status, changed.body);
  };
  return async (context) => {
    const { res, path, method, auth, json } = context;
    const one = method === "PUT" ? ONE_BOT.exec(path) : null;
    const listing = method === "GET" && path === TEAM_PEOPLE_PATH;
    const picture = method === "GET" ? PICTURE.exec(path) : null;
    const bulk = method === "PUT" && path === TEAM_REPORTS_TO_PATH;
    if (!one && !listing && !picture && !bulk) return PASS;
    if (listing && deps.directory) {
      // A person's permissions are told only to who manages bots, whose access screen names them.
      const managers = new Set(may(auth, "bots.manage") ? deps.directory.managersOfBots() : []);
      return json(res, 200, { people: deps.directory.active().map(({ key, name, email }) => ({ key, name, email, here: deps.presence?.(key).here ?? false, ...(managers.has(key) ? { managesBots: true } : {}) })) });
    }
    if (deps.directory && (one || bulk)) return onServer(context, deps.directory, one?.[1] ?? null);
    return picture ? json(res, 404, { error: "not found" }) : json(res, 400, userError("serverError.owner.teamOnly"));
  };
}
