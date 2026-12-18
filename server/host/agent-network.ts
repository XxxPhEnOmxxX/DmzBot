// The agents' network in server mode, wired to the box's egress gate and the bots' browser gate (2026-12-13-05's minimal
// wiring; the routes, the Audit log and the rest come with 2026-12-14-28): the policy in config.json, Livre without one,
// a bot's own list, the destinations log in the data folder, and who asked from the turn's record (turn-actor.ts).
import { join } from "node:path";

import { openDestinationsLog, type DestinationsLog } from "../agent-network/destinations-log.ts";
import { agentNetworkOf, type AgentNetwork, type AgentNetworkSource } from "../agent-network/policy.ts";
import type { BoxAgentNetwork } from "../bot-box/egress-gate.ts";
import type { EgressSetup } from "../browser/egress/registry.ts";
import type { TurnOwner } from "../turn-resources.ts";

export const DESTINATIONS_FOLDER = "agent-network-destinations";

export interface AgentNetworkHostDeps {
  /** DMZ_MODE=server. Off, there is no wiring and nothing is made in the data folder. */
  serverMode: boolean;
  dataDir: string;
  now?(): Date;
  /** Read at each new connection. */
  config(): { agentNetwork?: AgentNetwork };
  bot(id: string): { networkAllow?: readonly string[] } | undefined;
  /** Who asked for a turn (turn-actor.ts `turnActorOf`). */
  actorOf(threadId: string, generation: string): string | null;
  /** The turn running now in a conversation, if any. */
  activeGeneration(threadId: string): string | undefined;
  /** The turn holding a browser session now (TurnResources, `browser:<session>`). */
  holder(session: string): TurnOwner | undefined;
  /** The bot whose turn that is. */
  botOfTurn(turn: TurnOwner): string | null;
  /** Whether that person, by their key, may use this bot now: read at each connection, never kept. */
  mayDrive?(person: string, bot: string): boolean;
}

export interface AgentNetworkHost {
  log: DestinationsLog;
  /** For botBox.governNetwork. */
  box: BoxAgentNetwork;
  /** For browserEgress.configure. */
  browser: Required<Pick<EgressSetup, "agentNetwork">> & {
    /** For browserEgress's `who`, with the person driving the session's browser from a view, if anyone is. */
    who(session: string, driver?: { person: string; bot: string } | null): { bot: string; person: string | null; threadId?: string | null } | null;
  };
}

export function createAgentNetworkHost(deps: AgentNetworkHostDeps): AgentNetworkHost | null {
  if (!deps.serverMode) return null;
  const log = openDestinationsLog(join(deps.dataDir, DESTINATIONS_FOLDER), deps.now ?? (() => new Date()));
  log.prune();
  const source: AgentNetworkSource = {
    policy: () => agentNetworkOf(deps.config()),
    botAllow: (bot) => deps.bot(bot)?.networkAllow,
    record: (entry) => log.record(entry),
  };
  const personOf = (threadId: string) => {
    const generation = deps.activeGeneration(threadId);
    return generation === undefined ? null : deps.actorOf(threadId, generation);
  };
  /** A turn holding the session comes first. Without one, the person driving it from a view browses as themselves, while
   * they may use that bot. Otherwise a session keeps the bot of the last turn that held it, so its pages still loading
   * after that turn are that bot's. A turn whose bot is unknown has no identity. */
  const lastBot = new Map<string, string>();
  /** The conversation of the last turn that held the session: a browser belongs to one audience, so it is that
   * audience's, and the preview of what the bot builds there is what a view of the session shows. */
  const lastThread = new Map<string, string>();
  const who = (session: string, driver?: { person: string; bot: string } | null) => {
    const turn = deps.holder(session);
    if (turn) {
      const bot = deps.botOfTurn(turn);
      if (!bot) return null;
      lastBot.set(session, bot);
      lastThread.set(session, turn.threadId);
      return { bot, person: deps.actorOf(turn.threadId, turn.generation), threadId: turn.threadId };
    }
    if (driver) return deps.mayDrive?.(driver.person, driver.bot) ? { bot: driver.bot, person: driver.person, threadId: lastThread.get(session) ?? null } : null;
    const last = lastBot.get(session);
    return last ? { bot: last, person: null, threadId: lastThread.get(session) ?? null } : null;
  };
  return { log, box: { source, personOf }, browser: { who, agentNetwork: () => source } };
}
