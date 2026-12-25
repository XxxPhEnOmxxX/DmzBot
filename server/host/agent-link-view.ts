// What the web's reading of the links between agents (server/routes/agent-links.ts) takes from this server.
import { agentLinks } from "../agent-links/links.ts";
import { LINK_ROUNDS } from "../agent-links/turn.ts";
import { linkViews, outsideEntries, webActions, type OutsideViewDeps } from "../agent-links/view.ts";
import type { LinkWebAction } from "../../shared/agent-link-view.ts";
import type { AgentLink } from "../../shared/agent-link.ts";
import type { RequestAuth } from "../request-auth.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import { createAgentLinkRoutes } from "../routes/agent-links.ts";
import type { RouteHandler } from "../routes/pass.ts";
import type { BotRecord, TaskRecord } from "../store.ts";
import { linkFacts, type LinkFactsDeps } from "./agent-link-facts.ts";
import type { WorkLine } from "./automation-log.ts";

export interface AgentLinkViewHostDeps {
  store: AgentLinkStore;
  /** Tells the other side what the web did (the tool host's `announce`). */
  announce(personId: string, link: AgentLink, news: "paused" | "resumed" | "ended"): void;
  people: Pick<PeopleDirectory, "everyone" | "canManageBots">;
  manages?: LinkFactsDeps["manages"];
  org?: LinkFactsDeps["org"];
  appHeld?: LinkFactsDeps["appHeld"];
  /** Reads a person's connected apps, so a release is judged by what they hold now. */
  readApps?(personKey: string): Promise<void>;
  bots(): readonly BotRecord[];
  tasks(botId: string): readonly Pick<TaskRecord, "threadId" | "openedBy" | "createdAt">[];
  /** When the last message of a conversation was written. */
  lastAt(threadId: string): number | undefined;
  events(): readonly WorkLine[];
  /** What enters from outside: whether a bot's API is on, and the agents registered on the server. */
  apiOn(botId: string): boolean;
  outsiders(): OutsideViewDeps["agents"];
}

export function createAgentLinkViewHost(deps: AgentLinkViewHostDeps): RouteHandler {
  const facts = linkFacts({ people: deps.people, bot: (id) => deps.bots().find((one) => one.id === id), manages: deps.manages, org: deps.org, appHeld: deps.appHeld });

  /** The conversation that answers each link and was used last: a group's link has one per agent that asks. */
  const conversations = () => {
    const found = new Map<string, { botId: string; threadId: string; lastAt?: number; usedAt: number }>();
    for (const bot of deps.bots()) {
      for (const task of deps.tasks(bot.id)) {
        const linkId = task.openedBy?.kind === "link" ? task.openedBy.linkId : undefined;
        if (!linkId) continue;
        const lastAt = deps.lastAt(task.threadId), usedAt = lastAt ?? task.createdAt;
        if ((found.get(linkId)?.usedAt ?? -1) >= usedAt) continue;
        found.set(linkId, { botId: bot.id, threadId: task.threadId, lastAt, usedAt });
      }
    }
    return found;
  };

  const refusals = (linkId: string) => {
    const lines = deps.events().filter((one) => one.type === "gate-refused" && one.subject.kind === "link" && one.subject.id === linkId);
    if (!lines.length) return null;
    const last = lines.reduce((a, b) => (b.at > a.at ? b : a));
    return { count: lines.reduce((sum, one) => sum + one.count, 0), lastAt: last.at, ...(last.tool ? { tool: last.tool } : {}) };
  };

  const ops = agentLinks({ store: deps.store, facts });
  const viewerOf = (auth: RequestAuth) => {
    const key = auth.kind === "session" ? personKey(auth.session) : null;
    return deps.people.everyone().find((person) => person.key === key && person.state === "active") ?? null;
  };
  const settings = () => ({ policy: deps.store.policy(), rounds: deps.store.rounds() ?? LINK_ROUNDS });
  const NEWS = { pause: "paused", resume: "resumed", end: "ended" } as const;

  return createAgentLinkRoutes({
    act(auth, linkId, action: LinkWebAction) {
      const viewer = viewerOf(auth), link = viewer && deps.store.get(linkId);
      if (!viewer || !link || !webActions(link, viewer.id, facts).includes(action)) return false;
      const result = ops[action](viewer.id, link.id);
      if (result.ok) deps.announce(viewer.id, result.link, NEWS[action]);
      return result.ok;
    },
    settings(auth, change) {
      const viewer = viewerOf(auth);
      if (!viewer || !facts.isAdmin(viewer.id)) return false;
      if (change.rounds !== undefined) ops.setRounds(viewer.id, change.rounds);
      if (change.policy !== undefined) ops.setPolicy(viewer.id, change.policy);
      return true;
    },
    async views(auth) {
      const viewer = viewerOf(auth);
      if (!viewer) return null;
      const links = deps.store.list();
      const granters = new Set(links.filter((link) => link.released.sources?.length).map((link) => facts.keyOfPerson(link.grantedBy ?? "")));
      for (const granter of granters) if (granter) await deps.readApps?.(granter);
      const answering = conversations();
      const bot = (id: string) => deps.bots().find((one) => one.id === id);
      const nameOfPerson = (id: string) => deps.people.everyone().find((person) => person.id === id)?.name ?? null;
      const botName = (id: string) => { const one = bot(id); return one && !one.hidden && !defaultBotPerson(one) ? one.name : null; };
      const outside = outsideEntries(viewer.id, { facts, nameOfPerson, botName, botIds: deps.bots().filter((one) => !one.hidden).map((one) => one.id), apiOn: deps.apiOn, agents: deps.outsiders() });
      return {
        ...(outside.length ? { outside } : {}),
        links: linkViews(links, viewer.id, {
          facts, policy: settings().policy, rounds: settings().rounds, now: Date.now(),
          nameOfPerson,
          botName: (id) => { const one = bot(id); return one && !defaultBotPerson(one) ? one.name : null; },
          groupName: (id) => deps.org?.read().units.get(id)?.name ?? null,
          conversation: (link) => answering.get(link.id) ?? null,
          refusals,
        }),
        ...(facts.isAdmin(viewer.id) ? { settings: settings() } : {}),
      };
    },
  });
}
