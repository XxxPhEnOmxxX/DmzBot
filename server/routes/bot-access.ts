// PUT /api/bots/<id>/access { everyone, people }: who may use a bot, set whole (the app's Undo puts the previous one back).
// In server mode `people` are keys, only who manages bots changes it, and a new person must have an active account. On a
// Team Cloud they are addresses, whoever can edit the bot changes it, and a new person must be in the team. Security:
// this handler is the Team Cloud's gate. The bot's visibility follows in the same write so the rest of the server's "who
// sees it" checks stay true.
import type { BotAccess } from "../../shared/bot-access.ts";
import { sameAccess, visibilityFromAccess } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import type { WireBot } from "../../shared/wire.ts";
import { accessOf, parseBotAccess, peopleHere, sameAudience } from "../bot-visibility.ts";
import type { CloudTeam } from "../cloud-team.ts";
import { refusalFor } from "../host/bot-access-gate.ts";
import type { AdminActionRow } from "../admin-activity.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

const ONE_BOT = /^\/api\/bots\/([\w-]{1,128})\/access$/;

export interface BotAccessRouteDeps {
  team: CloudTeam | null;
  people: { has(email: string): boolean } | null;
  /** The people of server mode; null in local mode and on a Team Cloud. */
  serverPeople: Pick<PeopleDirectory, "isActive"> | null;
  store: Pick<Store, "bot" | "patchBot" | "groups" | "sections">;
  levelOf(auth: RequestAuth, botId: string): string;
  wireBot(bot: BotRecord): WireBot;
  publicGroupState(group: GroupRecord): unknown;
  broadcast(payload: Record<string, unknown>): void;
  audienceChanged(): void;
  /** Settings → Activity: the request is client-scoped, so the admin audit never sees it. */
  record?(auth: RequestAuth, row: Omit<AdminActionRow, "at" | "actor">): void;
  /** The sharing was written: whoever it newly names is told. */
  shared?(auth: RequestAuth, bot: BotRecord, before: BotAccess, after: BotAccess): void;
}

/** The bot's sharing with `next` applied: the owner is never listed (they always edit), and nobody new comes in from
 * outside the team. An entry the bot already had (an older list's address or @domain) may stay. */
export function settledAccess(bot: BotRecord, next: BotAccess, member: (email: string) => boolean): { ok: true; access: BotAccess } | { ok: false; error: string } {
  const before = accessOf(bot).people;
  const owner = botOwner(bot);
  const people: BotAccess["people"] = {};
  for (const [entry, level] of Object.entries(next.people)) {
    if (entry === owner) continue;
    if (!Object.hasOwn(before, entry) && !member(entry)) return { ok: false, error: `${entry} isn't in this team. Add people from the team.` };
    people[entry] = level;
  }
  return { ok: true, access: { everyone: next.everyone, people } };
}

/** Whom a request may give this bot to in server mode: active people, and whoever it was already given to. */
export const serverEntries = (bot: BotRecord | null | undefined, people: Pick<PeopleDirectory, "isActive">) =>
  peopleHere((key) => people.isActive(key) || Boolean(bot && Object.hasOwn(accessOf(bot).people, key)));

type AudienceDeps = Pick<BotAccessRouteDeps, "store" | "publicGroupState" | "broadcast" | "audienceChanged">;

/** Who sees the bot just changed: its rooms and the sections follow, and every stream's view is worked out again. */
export function announceAudience(deps: AudienceDeps, bot: Pick<BotRecord, "id">): void {
  for (const group of deps.store.groups.filter((candidate) => candidate.memberIds.includes(bot.id))) {
    deps.broadcast({ kind: "group", group: deps.publicGroupState(group) });
  }
  deps.broadcast({ kind: "sections", sections: deps.store.sections });
  deps.audienceChanged();
}

/** Stores a bot's sharing with its visibility in the same write, and tells everyone whose view of it changed. */
export function writeAccess(deps: AudienceDeps, bot: BotRecord, access: BotAccess): BotRecord | null {
  const visibility = visibilityFromAccess(access, botOwner(bot));
  const audienceMoved = !sameAudience(bot.visibility, visibility);
  const updated = deps.store.patchBot(bot.id, { access, visibility });
  if (updated && audienceMoved) announceAudience(deps, updated);
  return updated;
}

export function createBotAccessRoutes(deps: BotAccessRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const one = method === "PUT" ? ONE_BOT.exec(path) : null;
    if (!one) return PASS;
    const { team, people, serverPeople, store } = deps;
    if (!serverPeople && (!team || !people)) return json(res, 400, { error: "Only a team's bots are shared." });
    const bot = store.bot(one[1]!);
    if (!bot) return json(res, 404, userError("serverError.bot.missing"));
    if (serverPeople ? !may(auth, "bots.manage") : deps.levelOf(auth, bot.id) !== "edit") return json(res, 403, refusalFor(bot.name, "edit"));
    // Security invariant: a person's own DmzBot is theirs alone; no sharing is written for it, by anyone.
    if (serverPeople && bot.defaultBot?.person) return json(res, 409, { error: `${bot.name} is a person's own and is never shared.` });
    const body = await readBody(req);
    const current = store.bot(bot.id);
    if (!current) return json(res, 404, userError("serverError.bot.missing"));
    const parsed = parseBotAccess(body, serverPeople ? serverEntries(current, serverPeople) : undefined);
    if (!parsed.ok) return json(res, 400, { error: parsed.error });
    const settled = settledAccess(current, parsed.access, (entry) => serverPeople !== null || people!.has(entry));
    if (!settled.ok) return json(res, 400, { error: settled.error });
    const before = accessOf(current);
    const updated = writeAccess(deps, current, settled.access);
    if (updated && !sameAccess(before, settled.access)) {
      deps.record?.(auth, { category: "visibility", action: "access.update", target: { kind: "bot", id: updated.id, name: updated.name }, before: { access: before }, after: { access: settled.access } });
      deps.shared?.(auth, updated, before, settled.access);
    }
    return updated ? json(res, 200, { bot: deps.wireBot(updated) }) : json(res, 404, userError("serverError.bot.missing"));
  };
}
