// The agents' network in server mode, wired to the box's egress gate and the bots' browser gate (2026-12-13-05's minimal
// wiring): the policy in config.json, Livre without one, a bot's own list, the destinations log in the data folder, who
// asked from the turn's record (turn-actor.ts), and the routes and Audit log lines of 2026-12-14-28.
import { join } from "node:path";

import type { OwnedBot } from "../../shared/bot-owner.ts";
import { scopedPerson } from "../admin-activity.ts";
import { openDestinationsLog, type DestinationsLog } from "../agent-network/destinations-log.ts";
import { agentNetworkOf, type AgentNetwork, type AgentNetworkSource } from "../agent-network/policy.ts";
import type { BoxAgentNetwork } from "../bot-box/egress-gate.ts";
import { browserEgress, type EgressSetup } from "../browser/egress/registry.ts";
import { destinationChange } from "../agent-network/destination-list.ts";
import { createAgentNetworkRoutes } from "../routes/agent-network.ts";
import type { RouteHandler } from "../routes/pass.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { TurnOwner } from "../turn-resources.ts";
import { mayManageBot } from "./bot-manages.ts";
import { createDenialLines } from "./agent-network-denials.ts";

export const DESTINATIONS_FOLDER = "agent-network-destinations";

export interface AgentNetworkHostDeps {
  dataDir: string;
  now?(): Date;
  /** Read at each new connection. */
  config(): { agentNetwork?: AgentNetwork };
  bot(id: string): (OwnedBot & { name?: string; networkAllow?: readonly string[] }) | undefined;
  /** Saves the policy, for its route. */
  save?(patch: { agentNetwork: AgentNetwork }): void;
  /** A line of the Audit log. */
  record?(entry: { actor: string; event: "agents.network-changed" | "agents.network-denied"; details: Record<string, string | number> }): void;
  /** The id the Audit log knows a person by, from their key. */
  personId?(person: string): string | null;
  /** Who asked for a turn (turn-actor.ts `turnActorOf`). */
  actorOf(threadId: string, generation: string): string | null;
  /** The turn running now in a conversation, if any. */
  activeGeneration(threadId: string): string | undefined;
  /** The turn holding a browser session now (TurnResources, `browser:<session>`). */
  holder(session: string): TurnOwner | undefined;
  /** The bot whose turn that is. */
  botOfTurn(turn: TurnOwner): string | null;
  /** Whether that person, by their key, sees this bot now. */
  sees?(person: string, bot: string): boolean;
  /** Whether that person, by their key, may use this bot now: read at each connection, never kept. */
  mayDrive?(person: string, bot: string): boolean;
}

export interface AgentNetworkSettings {
  policy(): AgentNetwork;
  /** Saves the policy as `actor`, writes the Audit log line and closes what the old one opened. */
  savePolicy(actor: string, next: AgentNetwork): void;
  reached: DestinationsLog["list"];
  /** Whether that person, by their key, sees this bot: read at each call. */
  sees(person: string, bot: string): boolean;
}

export interface AgentNetworkHost {
  log: DestinationsLog;
  /** /api/agent-network and /api/bots/:id/network; none without `save`. */
  routes: RouteHandler[];
  /** What the route and the app_settings tool share: the one way the policy is saved, and what the tool reads. */
  settings: AgentNetworkSettings;
  /** Writes the denials still waiting for their window. */
  flush(): void;
  /** A person changed a bot's own list: a line, and what the old list opened is closed. */
  botListChanged(auth: RequestAuth, bot: { name: string; id: string }, before: readonly string[], after: readonly string[]): void;
  /** For botBox.governNetwork. */
  box: BoxAgentNetwork;
  /** For browserEgress.configure. */
  browser: Required<Pick<EgressSetup, "agentNetwork">> & {
    /** For browserEgress's `who`, with the person driving the session's browser from a view, if anyone is. */
    who(session: string, driver?: { person: string; bot: string } | null): { bot: string; person: string | null; threadId?: string | null } | null;
  };
}

export function createAgentNetworkHost(deps: AgentNetworkHostDeps): AgentNetworkHost {
  const log = openDestinationsLog(join(deps.dataDir, DESTINATIONS_FOLDER), deps.now ?? (() => new Date()));
  log.prune();
  const denials = createDenialLines(({ bot, person, host, port, reason }, count) => deps.record?.({
    actor: (person && deps.personId?.(person)) || "system",
    event: "agents.network-denied",
    details: { bot: deps.bot(bot)?.name ?? bot, botId: bot, host, port, reason, count },
  }));
  const source: AgentNetworkSource = {
    policy: () => agentNetworkOf(deps.config()),
    botAllow: (bot) => deps.bot(bot)?.networkAllow,
    record: (entry) => log.record(entry),
    denied: (entry) => denials.add(entry),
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
  const save = deps.save;
  const settings: AgentNetworkSettings = {
    policy: () => agentNetworkOf(deps.config()),
    savePolicy(actor, next) {
      // Read at the write, so the line says what this save replaced.
      const before = agentNetworkOf(deps.config());
      save?.({ agentNetwork: next });
      deps.record?.({ actor, event: "agents.network-changed", details: { scope: "server", mode: next.mode, ...destinationChange(before.destinations, next.destinations) } });
      browserEgress.dropConnections();
    },
    reached: (opts) => log.list(opts),
    sees: (person, bot) => deps.sees?.(person, bot) ?? false,
  };
  const routes = save ? [createAgentNetworkRoutes({
    policy: settings.policy,
    save: settings.savePolicy,
    destinations: settings.reached,
    bot: (id) => deps.bot(id),
    manages: mayManageBot,
  })] : [];
  const botListChanged: AgentNetworkHost["botListChanged"] = (auth, bot, before, after) => {
    const change = destinationChange(before, after);
    if (!change.added && !change.removed) return;
    deps.record?.({ actor: scopedPerson() ?? (auth.kind === "session" ? auth.session.userId ?? "system" : "system"), event: "agents.network-changed", details: { scope: "bot", bot: bot.name, botId: bot.id, ...change } });
    browserEgress.dropConnections();
  };
  return { log, routes, settings, flush: denials.flush, botListChanged, box: { source, personOf }, browser: { who, agentNetwork: () => source } };
}
