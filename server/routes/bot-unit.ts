// GET and PUT /api/bots/:id/unit (ADR 0014; 2026-12-13-11 F4): the group a bot is in. Putting a bot in a group gives that group's
// people the bot and its shared conversations, so it takes whoever manages the bot and both ends of the move: a bot in no
// group, or one taken out of its group, is `bots.manage`'s alone.
import { z } from "zod";

import type { AdminActionRow } from "../admin-activity.ts";
import { permissionRefusal } from "../identity/trust-fields.ts";
import { mayManageBot } from "../host/bot-manages.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

const PATH = /^\/api\/bots\/([\w-]+)\/unit$/;
const bodySchema = z.object({ unitId: z.string().min(1).max(128).nullable(), subgroups: z.boolean().optional() }).strict();

type Grouped = { id: string; name: string; unitId?: string; unitSubgroups?: boolean; defaultBot?: unknown };

export interface BotUnitDeps {
  bot(id: string): Grouped | null | undefined;
  patch(id: string, patch: { unitId: string | undefined; unitSubgroups: true | undefined }): unknown;
  /** Whether the group exists and is not archived. */
  living(unitId: string): boolean;
  managesUnit(person: string, unitId: string): boolean;
  /** Whether the group has someone who answers for its bots (Q769). */
  answered(unitId: string): boolean;
  /** The structure learns that the bot changed group (identity/org.ts). */
  moved(person: string, bot: { id: string; name: string }, to: string | null): void;
  record(auth: RequestAuth, row: Omit<AdminActionRow, "at" | "actor">): void;
  /** Who reads what changed: views are forgotten and members' streams start again. */
  changed(): void;
}

/** Whoever moves a bot manages it and both ends of the move; a bot in no group, or one taken out, is `bots.manage`'s. */
export const mayMoveBot = (who: { everyBot: boolean; managesBot: boolean; managesUnit(unitId: string): boolean }, from: string | null, to: string | null): boolean =>
  who.everyBot || (who.managesBot && from !== null && to !== null && who.managesUnit(from) && who.managesUnit(to));

export function createBotUnitRoutes(deps: BotUnitDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }: RouteContext) => {
    const id = method === "PUT" || method === "GET" ? PATH.exec(path)?.[1] : undefined;
    if (!id) return PASS;
    if (method === "GET") {
      const found = deps.bot(id);
      if (!found) return json(res, 404, userError("serverError.bot.missing"));
      if (!mayManageBot(auth, id)) return json(res, 403, permissionRefusal("bots.manage"));
      return json(res, 200, { unitId: found.unitId ?? null, subgroups: found.unitSubgroups === true });
    }
    const parsed = bodySchema.safeParse(await readBody(req));
    if (!parsed.success) return json(res, 400, { error: "expected { unitId: string | null, subgroups?: boolean }" });
    const bot = deps.bot(id);
    if (!bot) return json(res, 404, userError("serverError.bot.missing"));
    if (bot.defaultBot) return json(res, 409, { error: `${bot.name} is a person's own and is in no group.` });
    if (auth.kind !== "session") return json(res, 403, permissionRefusal("bots.manage"));
    const { unitId } = parsed.data, from = bot.unitId ?? null;
    if (unitId !== null && !deps.living(unitId)) return json(res, 404, { error: "there is no such group" });
    const person = personKey(auth.session);
    const who = { everyBot: may(auth, "bots.manage"), managesBot: mayManageBot(auth, id), managesUnit: (unit: string) => deps.managesUnit(person, unit) };
    if (!mayMoveBot(who, from, unitId)) return json(res, 403, permissionRefusal("bots.manage"));
    const subgroups = unitId !== null && (parsed.data.subgroups ?? (unitId === from && bot.unitSubgroups === true));
    const answer = { unitId, subgroups };
    if (unitId === from && subgroups === (bot.unitSubgroups === true)) return json(res, 200, answer);
    if (unitId !== null && unitId !== from && !deps.answered(unitId)) return json(res, 409, { error: "a group with bots and no members needs a responsible" });
    const before = { unitId: from, subgroups: bot.unitSubgroups === true };
    deps.patch(id, { unitId: unitId ?? undefined, unitSubgroups: subgroups || undefined });
    if (from !== unitId) deps.moved(person, { id, name: bot.name }, unitId);
    deps.record(auth, { category: "visibility", action: "unit.update", target: { kind: "bot", id, name: bot.name }, before, after: answer });
    deps.changed();
    return json(res, 200, answer);
  };
}
