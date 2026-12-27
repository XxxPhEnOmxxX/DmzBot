// Pausing a bot, a group or every bot: GET what is paused; POST {kind, id, paused} pauses or resumes one
// ({kind: "all", paused} every bot), and pausing also stops the work its bots are doing now. POST /api/turns/stop stops
// that work without pausing ({all: true} or {botIds}). Admin-scope routes: on a Team Cloud only an owner or admin pauses.
import { z } from "zod";

import type { BotHolds, PauseKind } from "../host/bot-holds.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotHoldRouteDeps {
  holds: BotHolds;
  /** The groups: a name when it exists, and whether this person (by key) manages it (ADR 0014 2.5). */
  groups: { name(unitId: string): string | null; manages(person: string, unitId: string): boolean };
  /** The bot's name when it exists here; null when it does not. */
  named(botId: string): string | null;
  /** Stops every running turn, routine run and hand-off of these bots; how many conversations it stopped. */
  stop(botIds: readonly string[]): Promise<number>;
  /** Every bot's id. */
  bots(): string[];
  /** Records the change in the admin activity log. */
  audit(entry: PauseEntry, auth: RequestAuth): void;
}
export interface PauseEntry { kind: PauseKind; id: string; name: string; paused: boolean }

/** Pauses or resumes, and records it, before it returns; `stopped` settles once the work that was running stopped. */
export function applyPause({ holds, stop, audit }: Pick<BotHoldRouteDeps, "holds" | "stop" | "audit">, entry: PauseEntry, auth: RequestAuth) {
  const { state, newlyHeld } = holds.set(entry.kind, entry.id, entry.paused);
  audit(entry, auth);
  return { state, stopped: entry.paused && newlyHeld.length ? stop(newlyHeld) : Promise.resolve(0) };
}

const body = z.union([
  z.object({ kind: z.literal("bot"), id: z.string().trim().min(1).max(200), paused: z.boolean() }).strict(),
  z.object({ kind: z.literal("all"), paused: z.boolean() }).strict(),
]);
const stopBody = z.union([
  z.object({ all: z.literal(true) }).strict(),
  z.object({ botIds: z.array(z.string().trim().min(1).max(200)).min(1).max(1_000) }).strict(),
]);
const unitBody = z.object({ paused: z.boolean() }).strict();
/** Beside the other group routes: open to every signed-in person, and refused here to whoever does not manage the group. */
const UNIT_PATH = /^\/api\/org\/units\/([\w-]{1,64})\/pause$/;
/** What the admin activity log names an all-bots pause by. */
const ALL = { id: "all", name: "Every bot" };

export function createBotHoldRoutes(deps: BotHoldRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path === "/api/turns/stop" && method === "POST") {
      const parsed = stopBody.safeParse(await readBody(req, 64_000).catch(() => null));
      if (!parsed.success) return void json(res, 400, { error: "Send all: true, or botIds: the bots whose work to stop." });
      const botIds = "all" in parsed.data ? deps.bots() : [...new Set(parsed.data.botIds)];
      const missing = botIds.filter((id) => deps.named(id) === null);
      if (missing.length) return void json(res, 404, { error: `No such bot: ${missing.join(", ")}.`, missing });
      return void json(res, 200, { botIds, stopped: await deps.stop(botIds) });
    }
    const unit = UNIT_PATH.exec(path)?.[1];
    if (unit && (method === "GET" || method === "PUT")) {
      const person = auth.kind === "session" && !auth.session.token ? auth.session.userId : undefined;
      if (!person) return void json(res, 403, { error: "only a signed-in person pauses a group", code: "denied" });
      const name = deps.groups.name(unit);
      if (name === null) return void json(res, 404, { error: "No such group." });
      if (!deps.groups.manages(personKeyOf(person), unit)) return void json(res, 403, { error: "Only who manages this group pauses it.", code: "denied" });
      if (method === "GET") return void json(res, 200, deps.holds.groupPause(unit));
      const parsed = unitBody.safeParse(await readBody(req, 4_096).catch(() => null));
      if (!parsed.success) return void json(res, 400, { error: "Send paused (true or false)." });
      return apply("unit", unit, name, parsed.data.paused);
    }
    if (path !== "/api/paused") return PASS;
    if (method === "GET") return void json(res, 200, { ...deps.holds.state(), heldBots: deps.holds.heldBots() });
    if (method !== "POST") return PASS;
    const parsed = body.safeParse(await readBody(req, 4_096).catch(() => null));
    if (!parsed.success) return void json(res, 400, { error: "Send kind bot with id, or kind all, and paused (true or false)." });
    const { kind, paused } = parsed.data;
    const id = parsed.data.kind === "all" ? ALL.id : parsed.data.id;
    const name = parsed.data.kind === "all" ? ALL.name : deps.named(id);
    if (name === null) return void json(res, 404, { error: "No such bot." });
    return apply(kind, id, name, paused);

    async function apply(kind: PauseKind, id: string, name: string, paused: boolean): Promise<void> {
      const { state, stopped } = applyPause(deps, { kind, id, name, paused }, auth);
      const count = await stopped;
      json(res, 200, { ...state, heldBots: deps.holds.heldBots(), stopped: count });
    }
  };
}
