// What this server knows of what goes up to a group's resource bot (demands/escalate.ts): who that bot and its person are,
// what may be told of the work, and the title they read.
import type { Demand, DemandCause } from "../../shared/demands.ts";
import type { EscalateDeps } from "../demands/escalate.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { mentionsKey, type SeenValues } from "../work-lines/key-guard.ts";

export interface DemandRaisesDeps {
  bot(id: string): { name: string; soul?: string; unitId?: string; defaultBot?: unknown } | null | undefined;
  resourceOf(unit: string): { bot: string; person: string } | null;
  /** The line of a person with a bot. */
  lineFor(bot: string, person: string): string | null;
  /** What this conversation had that may not leave it (host/line-review.ts); null when that cannot be known. */
  seen(thread: string): SeenValues | null;
  readOutside(thread: string): boolean;
  language(person: string): string | undefined;
}

const TITLES: Partial<Record<DemandCause, ServerLineKey>> = {
  failure: "server.demands.raisedFailure", "no-answer": "server.demands.raisedNoAnswer", authorization: "server.demands.raisedPermission",
};

export function createDemandRaises(deps: DemandRaisesDeps, threadsOf: (demand: string) => string[]): Omit<EscalateDeps, "automationOf"> {
  return {
    resourceOf(id) {
      const bot = deps.bot(id), found = bot?.unitId && !bot.defaultBot ? deps.resourceOf(bot.unitId) : null;
      const line = found && found.bot !== id ? deps.lineFor(found.bot, found.person) : null;
      return found && line !== null ? { ...found, line } : null;
    },
    /** Privacy: with a conversation that cannot be read, nothing says the words are free of it, so they stay. */
    need({ id, owner, need }: Demand) {
      const threads = threadsOf(id);
      if (!need || threads.length === 0) return null;
      const known = deps.bot(owner!)?.soul ?? "";
      for (const thread of threads) { const seen = deps.seen(thread); if (!seen || mentionsKey(need, seen, known)) return null; }
      return { text: need, outside: threads.some(deps.readOutside) };
    },
    title({ bot, person, cause, label }) {
      const said = serverLine(deps.language(person), TITLES[cause] ?? "server.demands.raisedStopped", { bot: (deps.bot(bot)?.name ?? bot).slice(0, 40) });
      return `${said}${label ? ` (${label})` : ""}`.slice(0, 120);
    },
  };
}
