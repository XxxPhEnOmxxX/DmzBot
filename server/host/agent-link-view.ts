// What the web's reading of the links between agents (server/routes/agent-links.ts) takes from this server.
import { connectionsOf } from "../../shared/connections.ts";
import { agentLinks } from "../agent-links/links.ts";
import { allowedBetween, groupPair, linkStatus } from "../agent-links/policy.ts";
import { LINK_ROUNDS } from "../agent-links/turn.ts";
import { exchangeOf, type ExchangeLine } from "../agent-links/exchange.ts";
import { requestsOf, type RequestLine } from "../agent-links/requests.ts";
import { linkViews, outsideEntries, readsExchange, requestReader, webActions, type OutsideViewDeps } from "../agent-links/view.ts";
import type { BotLinkInput, GroupLinkInput, LinkAskers, LinkLimit, LinkView, LinkViews, LinkWebAction } from "../../shared/agent-link-view.ts";
import { linkReader, type AgentLink, type LinkEnd, type LinkTermsInput } from "../../shared/agent-link.ts";
import type { OrgView } from "../../shared/org.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { LinkAsk } from "../studio/link-operations.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import { redactSecretsInText } from "../redact.ts";
import { createAgentLinkRoutes } from "../routes/agent-links.ts";
import type { RouteHandler } from "../routes/pass.ts";
import type { BotRecord, TaskRecord } from "../store.ts";
import { linkFacts, type LinkFactsDeps } from "./agent-link-facts.ts";
import type { WorkLine } from "./automation-log.ts";

export interface AgentLinkViewHostDeps {
  store: AgentLinkStore;
  /** Tells the other side what the web did (the tool host's `announce`). */
  announce(personId: string, link: AgentLink, news: "invited" | "accepted" | "added" | "changed" | "paused" | "resumed" | "ended"): void;
  /** A link changed: the screens that show the groups read again. */
  changed?(): void;
  messages(threadId: string): readonly (ExchangeLine & RequestLine)[];
  people: Pick<PeopleDirectory, "everyone" | "byId" | "byKey" | "keyOfEmail" | "canManageBots">;
  manages?: LinkFactsDeps["manages"];
  org?: LinkFactsDeps["org"];
  appHeld?: LinkFactsDeps["appHeld"];
  /** Reads a person's connected apps, so a release is judged by what they hold now. */
  readApps?(personKey: string): Promise<void>;
  bots(): readonly BotRecord[];
  /** Whether this person's list of bots has it. */
  sees(personKey: string, botId: string): boolean;
  /** The groups and people this person is shown (`GET /api/org`). */
  orgView(personKey: string): Pick<OrgView, "units" | "candidates">;
  tasks(botId: string): readonly Pick<TaskRecord, "threadId" | "openedBy" | "createdAt" | "busy" | "turnStartedAt">[];
  /** The person key a conversation was opened for. */
  openedFor(threadId: string): string | undefined;
  /** When the last message of a conversation was written. */
  lastAt(threadId: string): number | undefined;
  events(): readonly WorkLine[];
  /** What enters from outside: whether a bot's API is on, and the agents registered on the server. */
  apiOn(botId: string): boolean;
  outsiders(): OutsideViewDeps["agents"];
}

export function createAgentLinkViewHost(deps: AgentLinkViewHostDeps) {
  const facts = linkFacts({ people: deps.people, bot: (id) => deps.bots().find((one) => one.id === id), manages: deps.manages, org: deps.org, appHeld: deps.appHeld });

  /** The conversation that answers each link and was used last: a group's link has one per agent that asks. Security
   * invariant (ADR 0038): of one of the administration, only one opened for who reads it now. */
  const conversations = (links: readonly AgentLink[]) => {
    const readers = new Map(links.filter((link) => link.origin === "administration").map((link) => [link.id, facts.keyOfPerson(linkReader(link) ?? "")]));
    const found = new Map<string, { botId: string; threadId: string; lastAt?: number; usedAt: number }>();
    for (const bot of deps.bots()) {
      for (const task of deps.tasks(bot.id)) {
        const linkId = task.openedBy?.kind === "link" ? task.openedBy.linkId : undefined;
        if (!linkId || (readers.has(linkId) && deps.openedFor(task.threadId) !== readers.get(linkId))) continue;
        const lastAt = deps.lastAt(task.threadId), usedAt = lastAt ?? task.createdAt;
        if ((found.get(linkId)?.usedAt ?? -1) >= usedAt) continue;
        found.set(linkId, { botId: bot.id, threadId: task.threadId, lastAt, usedAt });
      }
    }
    return found;
  };

  /** Each link's conversations working now, in one pass over what is in memory: the list reads nothing per link. */
  const underWay = () => {
    const found = new Map<string, { count: number; since: number }>();
    for (const bot of deps.bots()) {
      for (const task of deps.tasks(bot.id)) {
        const linkId = task.busy && task.openedBy?.kind === "link" ? task.openedBy.linkId : undefined;
        if (!linkId) continue;
        const was = found.get(linkId), at = task.turnStartedAt ?? task.createdAt;
        found.set(linkId, { count: (was?.count ?? 0) + 1, since: Math.min(was?.since ?? at, at) });
      }
    }
    return found;
  };

  const refusals = (linkId: string) => {
    // What the link's own conversation refused, and what an automation's mandate did not let it ask over the link.
    const lines = deps.events().filter((one) => one.link === linkId
      || (one.type === "gate-refused" && one.subject.kind === "link" && one.subject.id === linkId));
    if (!lines.length) return null;
    const last = lines.reduce((a, b) => (b.at > a.at ? b : a));
    return { count: lines.reduce((sum, one) => sum + one.count, 0), lastAt: last.at, ...(last.tool && !last.link ? { tool: last.tool } : {}) };
  };

  const ops = agentLinks({ store: deps.store, facts, via: "screen" });
  const viewerOf = (auth: RequestAuth) => {
    const key = auth.kind === "session" ? personKey(auth.session) : null;
    const person = key === null ? null : deps.people.byKey(key);
    return person?.state === "active" ? person : null;
  };
  const settings = () => ({ policy: deps.store.policy(), rounds: deps.store.rounds() ?? LINK_ROUNDS });
  const NEWS = { accept: "accepted", approve: "accepted", pause: "paused", resume: "resumed", end: "ended" } as const;
  const DAY = 86_400_000;
  const termsOf = ({ can, rounds, days }: LinkLimit): Partial<LinkTermsInput> => ({
    ...(can ? { can } : {}), ...(rounds !== undefined ? { maxRounds: rounds } : {}), ...(days !== undefined ? { expiresAt: Date.now() + days * DAY } : {}),
  });
  /** The person and the link, when the web offers them this action on it; the route refuses the rest alike. */
  const offered = (auth: RequestAuth, linkId: string, action: LinkWebAction) => {
    const viewer = viewerOf(auth), link = viewer && deps.store.get(linkId);
    return viewer && link && webActions(link, viewer.id, facts, settings().policy).includes(action) ? { viewer: viewer.id, link } : null;
  };
  const told = (personId: string, link: AgentLink, news: Parameters<AgentLinkViewHostDeps["announce"]>[2]) => {
    deps.announce(personId, link, news);
    deps.changed?.();
  };

  /** Who manages a shared bot takes a released file off its link; `at` and `name` must still be what they saw. */
  const dropFile = (auth: RequestAuth, linkId: string, { at, name }: { at: number; name: string }): boolean => {
    const may = offered(auth, linkId, "end"), files = may?.link.released.files;
    if (!may || may.link.to.kind !== "bot" || files?.[at]?.name !== name) return false;
    const result = ops.change(may.viewer, may.link.id, { released: { ...may.link.released, files: files.filter((_, index) => index !== at) } });
    if (result.ok) told(may.viewer, result.link, "changed");
    return result.ok;
  };

  /** Security invariant: only who manages a shared bot chooses who asks it, and only among what they already see. */
  const askersOf = (auth: RequestAuth, botId: string): { viewer: string; askers: LinkAskers } | null => {
    const viewer = viewerOf(auth), shared = (one: BotRecord) => !one.hidden && !defaultBotPerson(one) && facts.personalOwner(one.id) === null;
    const bot = deps.bots().find((one) => one.id === botId);
    if (!viewer || !bot || !shared(bot) || !facts.managesBot(viewer.id, botId)) return null;
    const { units, candidates = [] } = deps.orgView(viewer.key);
    const people = new Map([...candidates, ...units.flatMap((unit) => unit.people?.filter((one) => one.active) ?? [])].map((one) => [one.id, one.name]));
    return {
      viewer: viewer.id,
      askers: {
        groups: units.map(({ id, name }) => ({ id, name })),
        bots: deps.bots().filter((one) => one.id !== botId && shared(one) && deps.sees(viewer.key, one.id)).map(({ id, name }) => ({ id, name })),
        people: [...people].map(([id, name]) => ({ id, name })),
      },
    };
  };
  /** Who asks and what they ask, as the rules take it; null when the web offers them no such link to ask for. */
  const proposal = (auth: RequestAuth, asked: GroupLinkInput | BotLinkInput | LinkAsk) => {
    const { can, rounds, days } = asked;
    const input: LinkTermsInput = { can: can ?? ["ask"], maxRounds: rounds ?? null, expiresAt: days === undefined ? null : Date.now() + days * DAY };
    if ("toPerson" in asked) {
      const { toPerson, from } = asked, viewer = viewerOf(auth);
      // Security invariant: a person is reached from the screen by the administration alone (Q793, ADR 0038).
      if (!viewer || !("administration" in asked) || !asked.administration || toPerson === viewer.id || !facts.personActive(toPerson)) return null;
      const bot = from.kind === "bot" ? deps.bots().find((one) => one.id === from.id) : null;
      if (from.kind === "bot" ? !bot || bot.hidden || defaultBotPerson(bot) || !deps.sees(viewer.key, bot.id) : !facts.personActive(from.id)) return null;
      const asking: LinkEnd = { kind: from.kind, id: from.id }, to: LinkEnd = { kind: "person", id: toPerson };
      return { viewer: viewer.id, from: asking, to, input: { ...input, can: can ?? [allowedBetween(facts, asking, to).can[0]!] } };
    }
    if ("toBot" in asked) {
      const { toBot, from } = asked, may = askersOf(auth, toBot);
      const choices = may && { group: may.askers.groups, bot: may.askers.bots, person: may.askers.people }[from.kind];
      if (!may || !choices?.some((one) => one.id === from.id)) return null;
      const asking: LinkEnd = from.kind === "group" ? { kind: "group", id: from.id, scope: "people" } : { kind: from.kind, id: from.id };
      return { viewer: may.viewer, from: asking, to: { kind: "bot", id: toBot } as LinkEnd, input };
    }
    const viewer = viewerOf(auth);
    if (!viewer || !facts.groupLives(asked.fromGroup) || !facts.groupLives(asked.toGroup)) return null;
    return { viewer: viewer.id, ...groupPair(asked.fromGroup, asked.toGroup, asked.allBots), input };
  };

  const nameOfPerson = (id: string) => deps.people.byId(id)?.name ?? null;
  /** What `linkViews` names the ends of a link by. */
  const naming = () => ({
    facts, nameOfPerson,
    botName: (id: string) => { const one = deps.bots().find((bot) => bot.id === id); return one && !defaultBotPerson(one) ? one.name : null; },
    groupName: (id: string) => deps.org?.read().units.get(id)?.name ?? null,
  });

  /** The links as this person is shown them; null for nobody active. */
  const listed = async (auth: RequestAuth): Promise<LinkView[] | null> => {
    const viewer = viewerOf(auth);
    if (!viewer) return null;
    const links = deps.store.list();
    const granters = new Set(links.filter((link) => link.released.sources?.length).map((link) => facts.keyOfPerson(link.grantedBy ?? "")));
    for (const granter of granters) if (granter) await deps.readApps?.(granter);
    const answering = conversations(links), working = underWay();
    // Whom the viewer finds on the map (`GET /api/org`): read once, and only for a take over that names somebody.
    let found: Set<string> | null = null;
    const sees = (_viewer: string, personId: string) => {
      if (!found) {
        const { units, candidates = [] } = deps.orgView(viewer.key);
        found = new Set([...candidates, ...units.flatMap((unit) => unit.people ?? [])].map((one) => one.id));
      }
      return found.has(personId);
    };
    return linkViews(links, viewer.id, {
      ...naming(), sees, policy: settings().policy, rounds: settings().rounds, now: Date.now(),
      conversation: (link) => answering.get(link.id) ?? null,
      refusals,
      running: (linkId) => working.get(linkId) ?? null,
    });
  };
  const views = async (auth: RequestAuth): Promise<LinkViews | null> => {
    const viewer = viewerOf(auth), links = await listed(auth);
    if (!viewer || !links) return null;
    const bot = (id: string) => deps.bots().find((one) => one.id === id);
    const botName = (id: string) => { const one = bot(id); return one && !one.hidden && !defaultBotPerson(one) ? one.name : null; };
    const outside = outsideEntries(viewer.id, { facts, nameOfPerson, botName, botIds: deps.bots().filter((one) => !one.hidden).map((one) => one.id), apiOn: deps.apiOn, agents: deps.outsiders() });
    return {
      ...(outside.length ? { outside } : {}),
      links,
      ...(facts.isAdmin(viewer.id) ? { settings: settings() } : {}),
    };
  };

  /** The links that apply now, for what a move of a bot changes (server/studio/impact.ts). */
  const active = () => deps.store.list().filter((link) => linkStatus(link, facts, settings().policy, Date.now()).status === "active");
  const viewOf = (viewerId: string, link: AgentLink) =>
    linkViews([link], viewerId, { ...naming(), policy: settings().policy, rounds: settings().rounds, now: Date.now(), conversation: () => null, refusals: () => null })[0] ?? null;
  const namesOf = (auth: RequestAuth, link: AgentLink): { from: string; to: string } | null => {
    const viewer = viewerOf(auth), found = viewer && viewOf(viewer.id, link);
    return found ? { from: found.from.name, to: found.to.name } : null;
  };
  /** Of the bot that asks over a link, or of the person's own, its id when it cannot send: `coordinate_bots` needs “Teamwork”. */
  const silent = (from: LinkEnd): string | null => {
    const bot = from.kind === "bot" ? deps.bots().find((one) => one.id === from.id)
      : from.kind === "person" ? deps.bots().find((one) => one.defaultBot && facts.personalOwner(one.id) === from.id) : undefined;
    return bot && !connectionsOf(bot).includes("teamwork") ? bot.id : null;
  };
  /** The names of one link's two ends, as `views` tells this person; null when it is not on their list. */
  const seen = (auth: RequestAuth, linkId: string): { from: string; to: string } | null => {
    const link = deps.store.get(linkId);
    return link && namesOf(auth, link);
  };
  /** What the web offers this person on a link of their list; null for any other. */
  const offers = (auth: RequestAuth, linkId: string) => {
    const viewer = viewerOf(auth), link = viewer && deps.store.get(linkId);
    return viewer && link && viewOf(viewer.id, link) ? { viewer: viewer.id, actions: webActions(link, viewer.id, facts, settings().policy) } : null;
  };

  const routes: RouteHandler = createAgentLinkRoutes({
    askers: (auth, botId) => askersOf(auth, botId)?.askers ?? null,
    act(auth, linkId, action) {
      const may = offered(auth, linkId, action);
      if (!may) return false;
      const result = ops[action](may.viewer, may.link.id);
      // Who grants says yes while the admin has not: the other side hears of it once it holds.
      if (result.ok) told(may.viewer, result.link, NEWS[action]);
      return result.ok;
    },
    limit(auth, linkId, change) {
      if (change.dropFile) return dropFile(auth, linkId, change.dropFile);
      const may = offered(auth, linkId, "limit");
      if (!may) return false;
      const result = ops.change(may.viewer, may.link.id, termsOf(change));
      if (result.ok) told(may.viewer, result.link, "changed");
      return result.ok;
    },
    create(auth, input) {
      const asked = proposal(auth, input);
      if (!asked) return "forbidden";
      const result = ops.request(asked.viewer, { from: asked.from, to: asked.to, ...asked.input });
      if (!result.ok) return result.reason === "exists" ? "exists" : "forbidden";
      const added = result.link.from.kind === "person" && result.link.from.id !== asked.viewer;
      told(asked.viewer, result.link, result.link.grantedBy === null ? "invited" : added ? "added" : "accepted");
      return "ok";
    },
    exchange(auth, linkId) {
      const viewer = viewerOf(auth), link = viewer && deps.store.get(linkId);
      if (!viewer || !link || !readsExchange(link, viewer.id, facts)) return null;
      return deps.bots().flatMap((bot) => deps.tasks(bot.id)
        .filter((task) => task.openedBy?.kind === "link" && task.openedBy.linkId === link.id)
        .flatMap((task) => exchangeOf(deps.messages(task.threadId), (text) => redactSecretsInText(text, bot.id))))
        .sort((a, b) => a.at - b.at);
    },
    requests(auth, linkId) {
      const viewer = viewerOf(auth), link = viewer && deps.store.get(linkId);
      const may = viewer && link ? requestReader(link, viewer.id, facts) : null;
      if (!may) return null;
      const people = new Map(deps.people.everyone().map((person) => [person.id, person.name]));
      return deps.bots().flatMap((bot) => deps.tasks(bot.id).flatMap((task) => {
        const opened = task.openedBy;
        if (opened?.kind !== "link" || opened.linkId !== linkId || !may(opened.botId)) return [];
        // A person's own agent is named as the person, as everywhere on this list.
        const from = people.get(facts.personalOwner(opened.botId) ?? "") ?? opened.name;
        return requestsOf(deps.messages(task.threadId), { from, busy: task.busy === true });
      })).sort((a, b) => a.at - b.at);
    },
    settings(auth, change) {
      const viewer = viewerOf(auth);
      if (!viewer || !facts.isAdmin(viewer.id)) return false;
      if (change.rounds !== undefined) ops.setRounds(viewer.id, change.rounds);
      if (change.policy !== undefined) ops.setPolicy(viewer.id, change.policy);
      deps.changed?.();
      return true;
    },
    views,
  });
  return {
    routes, listed, active, seen,
    /** What the Studio's operations on links are made of (server/studio/link-operations.ts). */
    studio: { store: deps.store, facts, proposal, offered: offers, names: (auth: RequestAuth, link: AgentLink) => namesOf(auth, link) ?? { from: "?", to: "?" }, groupName: (id: string) => naming().groupName(id) ?? "?", unconnected: silent, told },
    /** Between whom a link is; null when there is none. */
    ends: (linkId: string): Pick<AgentLink, "from" | "to"> | null => deps.store.get(linkId),
    personalOwner: facts.personalOwner,
  };
}
