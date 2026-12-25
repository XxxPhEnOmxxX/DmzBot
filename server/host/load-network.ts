// What one turn's data_load may reach (2026-12-23-06): the released internal addresses, unless the conversation is
// fenced, and the agents' internet access, the server's list narrowed by the bot's own (agent-network/policy.ts).
import { checkAgentConnection, type AgentNetworkSource } from "../agent-network/policy.ts";
import type { LoadNetwork } from "../data/load-address.ts";

export type LoadRefusal = "internal-address" | "outside-policy" | "outside-bot-list";

export interface LoadNetworkDeps {
  source: AgentNetworkSource | null;
  bot: string;
  person: string | null;
  internal: boolean;
  /** For the automation's follow-up. */
  refused(reason: LoadRefusal): void;
}

export function createLoadNetwork({ source, bot, person, internal, refused }: LoadNetworkDeps): LoadNetwork {
  /** Unreadable counts as restricted. */
  const restriction = (): LoadRefusal | null => {
    try {
      if (!source || source.policy().mode !== "free") return "outside-policy";
      return source.botAllow(bot)?.length ? "outside-bot-list" : null;
    } catch {
      return "outside-policy";
    }
  };
  return {
    internal,
    refused: () => refused("internal-address"),
    admit(target, { released = false, unverifiable = false } = {}) {
      const why = unverifiable ? restriction() : null;
      if (why) {
        try { source?.denied?.({ ...target, bot, person, reason: why === "outside-bot-list" ? why : "outside-policy" }); } catch { console.warn("[agent-network] a denial report failed"); }
        refused(why);
        return null;
      }
      const verdict = checkAgentConnection(target, { bot, person }, source, { released });
      if (verdict.allow) return { reached: verdict.reached };
      refused(verdict.reason === "outside-bot-list" ? "outside-bot-list" : "outside-policy");
      return null;
    },
  };
}
