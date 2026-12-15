// POST /api/bot-moves/:bot { state, team } and DELETE /api/bot-moves/:bot: a place of the person's own holding one of its
// bots while it moves to another of their places (one of their computers, or a server only they sign in to), letting it
// go on if the move stops, keeping it as the line that opens it there once it arrived, and having it back if that place
// ended (server/bot-moves.ts). "place-moving", "place-returning", "place-moved" and "place-arrived" hold the bot, hold
// its line as coming back, switch it and make it live where it came; "repoint" names where a line's bot lives now, and
// "back" has a line's bot here again once the place it names ended. GET says how the server keeps the bot and what its
// last arrival did. Admin scope: the person's own app runs the move. The place states are the owner's alone, and on a
// server everything is. No place begins a move ("place-moving", "place-returning", "repoint") while someone else can
// sign in there; the two switches finish a move that began, whoever can sign in by then, as a move past its first switch
// only goes forward. GET /api/bot-moves/:bot/size says how much a move of the bot would carry (server/bot-move-size.ts).
import { z } from "zod";

import { botMoveSize } from "../bot-move-size.ts";
import { personalTeam, type BotMoves } from "../bot-moves.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

const TEAM_ID = /^[\w-]{1,128}$/u;
const name = z.string().trim().min(1).max(80);
/** A place of the person's own. */
const place = z.object({ id: z.string().regex(TEAM_ID).refine(personalTeam), name });
const on = z.array(z.string().regex(/^(?:routine|call|webhook|app-event):[\w-]{1,128}$/u)).max(2_000);
const bodySchema = z.discriminatedUnion("state", [
  z.object({ v: z.literal(1), state: z.literal("back"), team: z.object({ id: z.string().regex(TEAM_ID), name }) }),
  z.object({ v: z.literal(1), state: z.literal("place-moving"), team: place, lapse: z.boolean().optional() }),
  z.object({ v: z.literal(1), state: z.literal("place-returning"), team: place }),
  z.object({ v: z.literal(1), state: z.literal("place-moved"), team: place }),
  z.object({ v: z.literal(1), state: z.literal("place-arrived"), team: place, on }),
  z.object({ v: z.literal(1), state: z.literal("repoint"), team: place, from: z.string().regex(TEAM_ID).refine(personalTeam) }),
]);
const BEGINS = new Set(["place-moving", "place-returning", "repoint"]);
const SEND = "send { v: 1, state, team: { id, name } } between places of your own: state \"place-moving\" | \"place-returning\" | \"place-moved\" "
  + "| \"place-arrived\" | \"back\" | \"repoint\" (with from: the id the line names)";
const NOT_OWNER = "Only this place's owner moves a bot to or from it.";

export interface BotMoveRouteDeps {
  moves: BotMoves | null;
  enabled: boolean;
  /** The request is the one person's whose place this is (index.ts cloudSendOwner). */
  owner(auth: RequestAuth): unknown;
  dataDir: string;
  store: { bot(id: string): BotRecord | null | undefined };
}

export function createBotMoveRoutes({ moves, enabled, owner, dataDir, store }: BotMoveRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const [, bot, size] = /^\/api\/bot-moves\/([\w-]{1,128})(\/size)?$/u.exec(path) ?? [];
    if (!bot) return PASS;
    if (!enabled || !moves) { req.resume(); return json(res, 404, { error: "Bots don't move to or from this place." }); }
    const onServer = moves.selfKind === "server";
    if ((onServer || size) && !owner(auth)) { req.resume(); return json(res, 403, { error: NOT_OWNER }); }
    if (size) {
      if (method !== "GET") { req.resume(); return json(res, 405, { error: "method not allowed" }); }
      const record = store.bot(bot);
      return record ? json(res, 200, { v: 1, ...await botMoveSize(dataDir, record) }) : json(res, 404, { error: "This bot is no longer here." });
    }
    if (method === "GET") {
      const state = moves.state(bot);
      return state ? json(res, 200, { v: 1, ...state }) : json(res, 404, { error: "This bot is no longer here." });
    }
    if (method === "DELETE") {
      const released = await moves.release(bot);
      return "refused" in released ? json(res, 409, { error: released.refused }) : json(res, 200, { v: 1, released: true });
    }
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = bodySchema.safeParse(await readBody(req, 512 * 1024));
    if (!parsed.success) return json(res, 400, { error: SEND });
    const body = parsed.data;
    if (body.state === "back") {
      const back = moves.back(bot, body.team);
      return "refused" in back ? json(res, 409, { error: back.refused }) : json(res, 200, { v: 1, released: true });
    }
    if (!owner(auth)) return json(res, 403, { error: NOT_OWNER });
    const refusal = BEGINS.has(body.state) ? moves.refusal() : null;
    if (refusal) return json(res, 409, { error: refusal, shared: true });
    if (body.state === "repoint") {
      const pointed = moves.repoint(bot, body.from, body.team);
      return "refused" in pointed ? json(res, 409, { error: pointed.refused }) : json(res, 200, { v: 1, movedTo: pointed.movedTo });
    }
    // `held: false`: no hold holds the bot any more (it lapsed, or was let go of); the move holds it again from the copy.
    const notHeld = () => (moves.state(bot)?.holding ? {} : { held: false });
    if (body.state === "place-arrived") {
      const arrived = await moves.arrived(bot, body.team, body.on);
      return "refused" in arrived ? json(res, 409, { error: arrived.refused, ...notHeld() }) : json(res, 200, { v: 1, ...arrived });
    }
    if (body.state === "place-moved") {
      const moved = moves.moved(bot, body.team);
      return "refused" in moved ? json(res, 409, { error: moved.refused, ...notHeld() }) : json(res, 200, { v: 1, ...moved });
    }
    const answer = await moves.hold(bot, body.team, body.state === "place-returning" ? { back: true } : { lapse: body.lapse === true });
    if ("busy" in answer) return json(res, 409, { error: `${answer.busy} is answering. The move goes on once it is done.`, busy: answer.busy });
    if ("refused" in answer) return json(res, 409, { error: answer.refused, ...(answer.here ? { here: true } : {}) });
    return json(res, 200, { v: 1, movedTo: answer.movedTo });
  };
}
