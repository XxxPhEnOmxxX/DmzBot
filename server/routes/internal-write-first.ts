// The write_first tool: POST /api/internal/write-first {to, text | template, matter, channel?, at?}, or {close, matter, to?}. Security invariant: the bot, the
// conversation and who orders it are the turn's, as the server knows them, and never what the call says.
import { z } from "zod";

import type { MessengerOrder, OrderTurn } from "../host/messenger-order.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const text = (max: number) => z.string().trim().min(1).max(max);
/** The lengths a person is told of are the order's own (host/messenger-order.ts). */
const TEMPLATE = z.strictObject({ name: text(512), language: text(40).optional(), fields: z.record(z.string().max(100), z.string().max(2_000)).optional() });
const BODY = z.union([
  z.strictObject({ to: text(200), text: text(20_000).optional(), template: TEMPLATE.optional(), matter: text(1_000), channel: text(200).optional(), at: text(40).optional() })
    .refine((asked) => asked.text !== undefined || asked.template !== undefined),
  z.strictObject({ close: z.literal(true), matter: text(1_000), to: text(200).optional() }),
]);

/** `run`: the entry channel's run behind this turn, which proves where an automation's number came from. */
export interface WriteFirstTurn extends OrderTurn { run?(): { id: string; channel: string } | null; active(): boolean; readBody(): Promise<unknown> }

export function createInternalWriteFirstRoutes(ask: (turn: OrderTurn & Pick<WriteFirstTurn, "run">, asking: Parameters<MessengerOrder["ask"]>[1]) => ReturnType<MessengerOrder["ask"]>) {
  return ({ botId, threadId, generation, run, active, readBody }: WriteFirstTurn): RouteHandler => async ({ res, path, method, json }) => {
    if (path !== "/api/internal/write-first") return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = BODY.safeParse(await readBody());
    // After the body, which may take a while to come.
    if (!active()) return json(res, 401, { error: "This turn is over." });
    if (!parsed.success) return json(res, 400, { error: "write_first takes to (one person), text (or template) and matter, and may take channel and at; or close: true with matter, and to when told. Nothing else." });
    const { ok, text: said } = await ask({ botId, threadId, generation, ...(run ? { run } : {}) }, parsed.data);
    // Reading the templates of a channel takes a while.
    if (!active()) return json(res, 401, { error: "This turn is over." });
    return ok ? json(res, 200, { text: said }) : json(res, 409, { error: said });
  };
}
