// A provider's usage limit in server mode (2026-12-17-10): a person continues the work it stopped, or tries again, in a
// conversation they see and either asked for, own, or have to themselves; `providers.manage` needs only to see it. A
// member is told what is held and until when, never the account's name or how much of it everyone used.
import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import type { EngineLimit, EngineLimitsReport } from "../../shared/limit-reset.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";

export interface LimitResumeDeps {
  visibleFor(auth: RequestAuth): { bot(id: string): boolean; thread(id: string): boolean };
  bot(botId: string): OwnedBot | undefined;
  /** The person of the turn that last ran in this conversation. */
  turnPerson(threadId: string): string | null;
  privateTo(threadId: string): string | null;
}

const KINDS: Record<EngineLimit["driver"], string> = { claude: "Claude", codex: "Codex", grokBuild: "Grok", grok: "Grok", opencode: "OpenCode", antigravity: "Antigravity" };

export function createLimitResumeAccess(deps: LimitResumeDeps) {
  /** A signed-in person without `providers.manage`; the local mode has no such person. */
  const member = (auth: RequestAuth): boolean => auth.kind === "turn" || (auth.kind === "session" && Boolean(auth.principal) && !may(auth, "providers.manage"));
  return {
    member,
    /** Why this person may not continue or release this conversation; null when they may. */
    refusal(auth: RequestAuth, botId: string, threadId: string): { status: number; error: string } | null {
      if (auth.kind === "turn") return { status: 403, error: "Only who asked for this work, or the bot's owner, can do this." };
      if (auth.kind !== "session" || !auth.principal) return null;
      const visible = deps.visibleFor(auth);
      if (!visible.bot(botId) || !visible.thread(threadId)) return { status: 404, error: "no such conversation" };
      const person = personKey(auth.session), bot = deps.bot(botId);
      if (!member(auth) || deps.turnPerson(threadId) === person || (bot && botOwner(bot) === person) || deps.privateTo(threadId) === person) return null;
      return { status: 403, error: "Only who asked for this work, or the bot's owner, can do this." };
    },
    report(auth: RequestAuth, report: EngineLimitsReport): EngineLimitsReport {
      if (!member(auth)) return report;
      return { checkedAt: report.checkedAt, engines: report.engines.filter((limit) => limit.blocked).map(({ engine, driver, window, resetsAt, held }) =>
        ({ engine, name: KINDS[driver], driver, window, usedPercent: 100, resetsAt, blocked: true, ...(held ? { held } : {}) })) };
    },
  };
}

export type LimitResumeAccess = ReturnType<typeof createLimitResumeAccess>;
