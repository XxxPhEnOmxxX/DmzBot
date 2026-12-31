// The messenger tool: POST /api/internal/messenger {action, to?}. Security invariant: the conversation and the bot are the
// turn's, as the server knows them, and never what the call says.
import { z } from "zod";

import type { MatterAsk } from "../host/messenger-matter.ts";
import type { LeftAsk } from "../host/messenger-messages-left.ts";
import type { Transferred, TransferAsk } from "../host/messenger-transfer.ts";
import type { TriggerSaid, TriggerTurn } from "../host/messenger-trigger-speech.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const PATH = "/api/internal/messenger";
const BODY = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("transfer"), to: z.string().trim().min(1).max(200) }),
  z.strictObject({ action: z.literal("stop_messages") }),
  z.strictObject({ action: z.literal("speak"), text: z.string().trim().min(1).max(4_000) }),
  z.strictObject({ action: z.literal("report"), text: z.string().max(4_000), quote: z.string().max(4_000).optional(), matter: z.string().max(200).optional(), done: z.boolean().optional(), owes: z.boolean().optional() }),
  z.strictObject({ action: z.literal("off_matter") }),
  z.strictObject({ action: z.literal("left_read") }),
  z.strictObject({ action: z.enum(["left_ignore", "left_block"]), number: z.number().int().positive() }),
  z.strictObject({ action: z.literal("left_settings"), off: z.boolean().optional(), every_hours: z.number().int().min(1).max(168).optional() }),
]);
const NOT_SENT: Record<Extract<TriggerSaid, { ok: false }>["why"], string> = {
  mode: "Not sent: you may not speak first in this group now.",
  quiet: "Not sent: the group asked you not to start messages for now.",
  mandate: "Not sent: what you were allowed to do here does not include sending.",
  limit: "Not sent: this group already had as many messages from you as an hour takes.",
  "saw-more": "Not sent: this work, or one before it, saw something the group may not see, so it does not speak there again. Do not try another way.",
  unknown: "Not sent: this could not be checked, or there is no group to speak in.",
};
const NOT_HERE = "Not done: the message you are answering did not come by a messenger.";
const REFUSED = {
  "not-here": NOT_HERE,
  "not-owner": "Not done: another bot has this conversation already. End your turn; what you write does not reach them.",
  "back-and-forth": "Not done: this conversation went from bot to bot and back, and nobody wrote since. Answer them yourself.",
  taken: "Not done: a person took this conversation over, and only they can pass it on.",
} as const;

const NOT_YOURS = "Not done: this is only for your person, on their own channel, in a turn they asked.";

export interface InternalMessengerDeps {
  /** What strangers left for the person of this turn (host/messenger-messages-left.ts). Null: it is not theirs to ask. */
  left?(turn: TriggerTurn, ask: LeftAsk): Promise<{ ok: boolean; text: string } | null>;
  transfer(ask: TransferAsk): Transferred;
  /** False: this conversation is of no messenger. */
  stop(threadId: string, botId: string): boolean;
  /** In the group of the trigger this turn works for (messenger-trigger-speech.ts). */
  say?(turn: TriggerTurn, text: string): TriggerSaid;
  /** In a conversation held to a matter (host/messenger-matter.ts). */
  matter(threadId: string, botId: string, ask: MatterAsk): { ok: boolean; text: string };
}
export interface MessengerTurn { botId: string; threadId: string; generation?: string; active(): boolean; readBody(): Promise<unknown> }

function told(done: Transferred): { status: number; body: Record<string, string> } {
  if (done.ok) return { status: 200, body: { text: "asked" in done
    ? "They were asked whether a summary of your conversation goes with it. It is passed on once they answer. End your turn without repeating the question."
    : `Passed on: ${done.to} answers them from now on, starting with this message. End your turn; what you write now does not reach them.` } };
  if (done.why !== "no-bot") return { status: 409, body: { error: REFUSED[done.why] } };
  return { status: 409, body: { error: done.others.length ? `Not done: it can go only to one of these: ${done.others.join(", ")}.` : "Not done: there is no other bot on this channel that may answer them. Answer them yourself." } };
}

export function createInternalMessengerRoutes({ transfer, stop, say, matter, left }: InternalMessengerDeps) {
  return ({ botId, threadId, generation = "", active, readBody }: MessengerTurn): RouteHandler => async ({ res, path, method, json }) => {
    if (path !== PATH) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = BODY.safeParse(await readBody());
    // After the body, which may take a while to come.
    if (!active()) return json(res, 401, { error: "This turn is over." });
    if (!parsed.success) return json(res, 400, { error: "messenger takes action: transfer, with to (the other bot's name), stop_messages, or speak, with text; or, where one is open, report (text, quote, matter, done, owes) or off_matter; or, for what strangers left, left_read, left_ignore or left_block (number), left_settings (off, every_hours). Nothing else." });
    if (parsed.data.action === "speak") {
      const said = say?.({ botId, threadId, generation }, parsed.data.text) ?? { ok: false as const, why: "unknown" as const };
      return said.ok ? json(res, 200, { text: "Sent to the group. It goes out in about a minute." }) : json(res, 409, { error: NOT_SENT[said.why] });
    }
    if (parsed.data.action === "report" || parsed.data.action === "off_matter") {
      const done = matter(threadId, botId, parsed.data);
      return json(res, done.ok ? 200 : 409, done.ok ? { text: done.text } : { error: done.text });
    }
    if (parsed.data.action === "stop_messages") {
      return stop(threadId, botId) ? json(res, 200, { text: "Done: they were told, and how to have messages again. End your turn; what you write now does not reach them." }) : json(res, 409, { error: NOT_HERE });
    }
    if (parsed.data.action !== "transfer") {
      const done = await left?.({ botId, threadId, generation }, parsed.data) ?? { ok: false, text: NOT_YOURS };
      return json(res, done.ok ? 200 : 409, done.ok ? { text: done.text } : { error: done.text });
    }
    const { status, body } = told(transfer({ thread: threadId, bot: botId, to: parsed.data.to, by: { bot: botId } }));
    return json(res, status, body);
  };
}
