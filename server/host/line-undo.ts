// An operator takes back a skill change the review made on its own in a line of work of their bot (ADR 0034, item 8). They
// may neither read the conversation nor edit the bot, so this answers for that one receipt alone, by the route and the
// body everyone else undoes with. Anything else is told as a conversation that is not there. The record comes first: a
// change that cannot be recorded is not undone.
import type { IncomingMessage, ServerResponse } from "node:http";

import type { OperatorKey } from "../../shared/bot-operators.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { LEARN_SOURCE_PREFIX } from "../skill-learn.ts";
import { REVIEW_SOURCE } from "../skill-review.ts";
import type { OptionCardData } from "../store.ts";
import { NO_SUCH_CONVERSATION } from "./team-private.ts";

const UNDO = /^\/api\/threads\/([\w-]+)\/undo$/;

export interface LineUndoDeps {
  isLine(threadId: string): boolean;
  botOf(threadId: string): { id: string; name: string } | null | undefined;
  /** Whether they may already answer the bot's cards, as someone who edits it. */
  edits(auth: RequestAuth, botId: string): boolean;
  isOperator(botId: string, who: OperatorKey): boolean;
  personId(person: string): string | null;
  card(threadId: string, requestId: string): OptionCardData | undefined;
  record(entry: AuditEntry): void;
  readBody(req: IncomingMessage): Promise<unknown>;
  undo(auth: RequestAuth, res: ServerResponse, threadId: string, requestId: string): void | Promise<void>;
  json(res: ServerResponse, status: number, body: unknown): void;
}

export function createLineUndo(deps: LineUndoDeps) {
  /** Who this is, when the bot of this line is one they operate. */
  const operated = (auth: RequestAuth, threadId: string) => {
    if (auth.kind !== "session" || auth.session.token || !deps.isLine(threadId)) return null;
    const bot = deps.botOf(threadId), person = personKey(auth.session);
    return bot && deps.isOperator(bot.id, `person:${person}`) ? { bot, actor: deps.personId(person) } : null;
  };
  /** The skill this receipt says the review changed on its own, for this bot alone. */
  const reviewed = (threadId: string, requestId: string) => {
    const card = requestId ? deps.card(threadId, requestId) : undefined, skill = card?.skillRequest;
    return card?.autoApplied && skill && skill.botId === deps.botOf(threadId)?.id && skill.source === `${LEARN_SOURCE_PREFIX}${REVIEW_SOURCE}` && !skill.shared && !skill.allBots && !skill.teammates
      ? { name: skill.name, undone: card.undone === true } : null;
  };
  async function answer(auth: RequestAuth, res: ServerResponse, threadId: string, requestId: string): Promise<void> {
    const by = operated(auth, threadId), skill = reviewed(threadId, requestId);
    if (!by?.actor || !skill) return deps.json(res, 404, { error: NO_SUCH_CONVERSATION });
    if (!skill.undone) deps.record({ actor: by.actor, event: "agents.line-skill-undone", target: by.bot.id, details: { bot: by.bot.name, botId: by.bot.id, resource: skill.name } });
    await deps.undo(auth, res, threadId, requestId);
  }
  return {
    /** An operator is refused in a line they read as in one they do not. */
    masks: (auth: RequestAuth, threadId: string): boolean => operated(auth, threadId) !== null,
    /** For a conversation hidden from whoever asks. False: they do not operate its bot, and are told as anyone is. */
    async hidden({ req, res, auth, method, path }: { req: IncomingMessage; res: ServerResponse; auth: RequestAuth; method: string; path: string }): Promise<boolean> {
      const threadId = method === "POST" ? UNDO.exec(path)?.[1] : undefined;
      if (!threadId || !operated(auth, threadId)) return false;
      const body: unknown = await deps.readBody(req);
      // The grant is asked again in `answer`: it may have ended while the body arrived.
      await answer(auth, res, threadId, body && typeof body === "object" && "requestId" in body && typeof body.requestId === "string" ? body.requestId : "");
      return true;
    },
    /** For who reads the conversation. False: another card, or someone who edits the bot, judged as always. */
    async visible(auth: RequestAuth, res: ServerResponse, threadId: string, requestId: string): Promise<boolean> {
      const bot = auth.kind === "session" && deps.isLine(threadId) ? deps.botOf(threadId) : null;
      if (!bot || deps.edits(auth, bot.id) || !reviewed(threadId, requestId)) return false;
      await answer(auth, res, threadId, requestId);
      return true;
    },
  };
}
