// Who may hold a voice call or dictate in server mode (2026-12-17-08): any person, on a bot they may chat with, in a
// conversation they read, while no spend cap is reached. Security: asked when the call starts and again each time it
// acts, so losing the bot ends it. In local mode nothing here refuses.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userErrorFields } from "../user-errors.ts";

export interface VoiceAccessDeps {
  perPerson: boolean;
  levelOf(auth: RequestAuth, botId: string): BotAccessLevel;
  sees(auth: RequestAuth, threadId: string): boolean;
  botOfThread(threadId: string): string | undefined;
  /** Throws the refusal of new work a reached budget or usage cap holds; without a bot, the server's own caps. */
  assertBudget(botId?: string): void;
}

export interface VoiceRefusal {
  status: number;
  body: { error: string; code?: string };
}

export function createVoiceAccess(deps: VoiceAccessDeps) {
  const mayChat = (auth: RequestAuth, botId: string) => ["chat", "edit"].includes(deps.levelOf(auth, botId));
  function capped(botId?: string): VoiceRefusal | null {
    try {
      deps.assertBudget(botId);
      return null;
    } catch (error) {
      return { status: 409, body: { error: error instanceof Error ? error.message : String(error), code: "spend_cap", ...userErrorFields(error) } };
    }
  }
  return {
    /** Whose call it is: each person runs one of their own. "" is the server's one, for a request with no session. */
    owner: (auth: RequestAuth): string => (deps.perPerson && auth.kind === "session" ? personKey(auth.session) : ""),
    mayStillUse(auth: RequestAuth, threadId: string): boolean {
      if (!deps.perPerson) return true;
      const botId = deps.botOfThread(threadId);
      return botId !== undefined && deps.sees(auth, threadId) && mayChat(auth, botId);
    },
    callRefusal(auth: RequestAuth, botId: string, threadId: string): VoiceRefusal | null {
      if (!deps.perPerson) return null;
      if (!deps.sees(auth, threadId)) return { status: 404, body: { error: "no such conversation" } };
      if (!mayChat(auth, botId)) return { status: 403, body: { error: "You may view this bot, not talk to it." } };
      return capped(botId);
    },
    dictationRefusal: (): VoiceRefusal | null => (deps.perPerson ? capped() : null),
  };
}
