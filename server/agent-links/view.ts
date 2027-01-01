// Who sees which links between agents, and what of each (2026-12-13-14, L5a). Security invariant: a side of a link sees
// its structure (a group's member counts as one, without what happened on it), who administers sees every link's
// structure, anyone else sees nothing of it; the conversation and the
// name of a refused tool go only to who reads that conversation anyway (`linkReader`).
import { linkReader, type AgentLink, type LinkEnd, type LinkPolicy, type Released } from "../../shared/agent-link.ts";
import type { LinkView, LinkViewEnd, LinkWebAction, OutsideEntry } from "../../shared/agent-link-view.ts";
import { appsReleased, classesReleased, usesReleased } from "./apps.ts";
import { controls, grants, linkStatus, type LinkFacts, lostGrant, takeOverReader } from "./policy.ts";

/** What the released classes do in the released apps (apps.ts); none when they do nothing. */
function writesOf(released: Released): LinkView["writes"] {
  const apps = appsReleased(released), classes = classesReleased(released);
  const actions = WRITES.filter(([, app, cls]) => apps.includes(app) && classes.includes(cls)).map(([action]) => action);
  return actions.length ? { actions, recipients: released.recipients ?? [] } : undefined;
}
const WRITES = [["draft", "gmail", "write"], ["send", "gmail", "send-pay"], ["event", "googlecalendar", "write"], ["invite", "googlecalendar", "send-pay"]] as const;

export interface LinkViewDeps {
  facts: LinkFacts;
  policy: LinkPolicy;
  /** Rounds per request of a link that names none. */
  rounds: number;
  now: number;
  nameOfPerson(personId: string): string | null;
  /** Whether this viewer finds that person on the map; nobody is named where it is not given. */
  sees?(viewerId: string, personId: string): boolean;
  botName(botId: string): string | null;
  groupName(groupId: string): string | null;
  conversation(link: AgentLink): { botId: string; threadId: string; lastAt?: number } | null;
  refusals(linkId: string): { count: number; lastAt: number; tool?: string } | null;
  running?(linkId: string): { count: number; since: number } | null;
}

/** A link between two groups' bots, the one the web also combines (spec, Q794). */
export const betweenGroups = ({ from, to }: Pick<AgentLink, "from" | "to">): boolean =>
  from.kind === "group" && from.scope !== "people" && to.kind === "group" && to.scope !== "people";

/** Security invariant: only the responsibles of the two groups, and of those above them, read what was asked and
 * answered over a link. No permission gives it (ADR 0011), and no other link has it. */
export function readsExchange(link: AgentLink, viewer: string, facts: LinkFacts): boolean {
  return link.state !== "ended" && betweenGroups(link) && (facts.answersFor(viewer, link.from.id) || facts.answersFor(viewer, link.to.id));
}

/** Security invariant: who answers for the asked bot follows every request, who asks only their own agent's, and nobody
 * else any: null. Between two groups only their responsibles, never by permission (ADR 0011), as `readsExchange`. */
export function requestReader(link: AgentLink, viewer: string, facts: LinkFacts): ((askerBotId: string) => boolean) | null {
  if (link.state === "ended") return null;
  if (betweenGroups(link)) return facts.answersFor(viewer, link.from.id) || facts.answersFor(viewer, link.to.id) ? () => true : null;
  if (linkReader(link) === viewer || controls(facts, viewer, link.to)) return () => true;
  // Of one of the administration, managing the shared bot that asks gives nothing of what the person answered.
  if (link.origin === "administration" && link.from.kind === "bot" && facts.personalOwner(link.from.id) === null) return null;
  const member = link.from.kind === "group" && facts.groupsOf(viewer).includes(link.from.id);
  return member || controls(facts, viewer, link.from) ? (botId) => controls(facts, viewer, { kind: "bot", id: botId }) : null;
}

/** Security invariant (Q793): between people's agents the web does nothing, not even undo. It pauses, resumes and undoes
 * a link that asks a shared bot, for who manages that bot, and combines only one between two groups' bots. The route
 * refuses whatever is not offered here. */
export function webActions(link: AgentLink, viewer: string, facts: LinkFacts, policy: LinkPolicy): LinkWebAction[] {
  if (link.state === "ended") return [];
  // Security invariant (ADR 0038, item 4): only who administers acts on one of the administration.
  if (link.origin === "administration") {
    if (!facts.isAdmin(viewer)) return [];
    // Taken over only when it stopped for who made it or for who reads it, and only where somebody would read it.
    const left = lostGrant(link, facts) && takeOverReader(link, facts, viewer) !== null;
    return [...(left ? ["accept" as const] : []), "limit", link.fromPausedBy !== null || link.toPausedBy !== null ? "resume" : "pause", "end"];
  }
  if (betweenGroups(link)) {
    const asking = controls(facts, viewer, link.from), answering = controls(facts, viewer, link.to);
    const accept: LinkWebAction[] = answering && link.grantedBy === null && facts.personActive(link.requestedBy) ? ["accept"] : [];
    const approve: LinkWebAction[] = policy === "admin" && link.adminBy === null && facts.isAdmin(viewer) ? ["approve"] : [];
    if (!asking && !answering) return approve;
    const paused = (asking && link.fromPausedBy !== null) || (answering && link.toPausedBy !== null);
    return [...accept, ...approve, "limit", paused ? "resume" : "pause", "end"];
  }
  if (link.to.kind !== "bot" || facts.personalOwner(link.to.id) !== null || !facts.managesBot(viewer, link.to.id)) return [];
  const paused = link.toPausedBy !== null || (link.fromPausedBy !== null && controls(facts, viewer, link.from));
  return [paused ? "resume" : "pause", "end"];
}

export function linkViews(links: readonly AgentLink[], viewer: string, deps: LinkViewDeps): LinkView[] {
  const { facts } = deps;
  const endOf = (end: LinkEnd): LinkViewEnd => {
    const mine = controls(facts, viewer, end);
    const owner = end.kind === "person" ? end.id : end.kind === "bot" ? facts.personalOwner(end.id) : null;
    if (owner !== null) return { kind: "person", name: deps.nameOfPerson(owner) ?? "?", mine };
    if (end.kind === "bot") return { kind: "bot", name: deps.botName(end.id) ?? "?", botId: end.id, mine };
    if (end.kind !== "group") return { kind: end.kind, name: end.id, mine };
    const member = end.scope === "people" && facts.groupsOf(viewer).includes(end.id);
    return { kind: end.kind, name: deps.groupName(end.id) ?? "?", mine, ...(member ? { member: true as const } : {}), groupId: end.id, scope: end.scope };
  };
  const administers = facts.isAdmin(viewer);
  /** Who starts reading it with the yes of a take over; unnamed to who does not find them. */
  const nextReaderOf = (link: AgentLink, actions: LinkWebAction[]) => {
    if (link.origin !== "administration" || !actions.includes("accept")) return {};
    const next = takeOverReader(link, facts, viewer);
    if (next === null || next === link.readerId) return {};
    const name = deps.sees?.(viewer, next) ? deps.nameOfPerson(next) : null;
    return { nextReader: name === null ? {} : { name } };
  };
  return links.flatMap((link) => {
    if (link.state === "ended") return [];
    const from = endOf(link.from);
    // A group's member sees the link they may ask through, never what the other members asked over it.
    const side = controls(facts, viewer, link.from) || controls(facts, viewer, link.to) || grants(facts, viewer, link.to);
    const party = side || from.member === true;
    if (!party && !administers) return [];
    const reads = linkReader(link) === viewer;
    // Of one of the administration, who only administers it sees that it is there and its terms, nothing that passed.
    const answers = link.to.kind === "group" ? facts.answersFor(viewer, link.to.id) : controls(facts, viewer, link.to);
    const onlyTerms = (!side && !administers) || (link.origin === "administration" && !reads && !answers);
    const conversation = onlyTerms ? null : deps.conversation(link);
    const refused = onlyTerms ? null : deps.refusals(link.id);
    const running = onlyTerms ? null : deps.running?.(link.id) ?? null;
    const actions = webActions(link, viewer, facts, deps.policy);
    const writes = reads ? writesOf(link.released) : undefined;
    return [{
      id: link.id, from, to: endOf(link.to), side: party ? "mine" as const : "network" as const,
      ...(link.origin === "administration" ? { administration: true as const } : {}),
      ...nextReaderOf(link, actions),
      ...(administers && link.origin === "administration" && link.to.kind === "group" && lostGrant(link, facts) && takeOverReader(link, facts, viewer) === null ? { noReader: true as const } : {}),
      can: link.can, reads: usesReleased(link.released), ...(writes ? { writes } : {}), rounds: link.maxRounds ?? deps.rounds, expiresAt: link.expiresAt,
      standing: linkStatus(link, facts, deps.policy, deps.now),
      ...(conversation?.lastAt === undefined ? {} : { lastUsedAt: conversation.lastAt }),
      ...(refused ? { refusals: { count: refused.count, lastAt: refused.lastAt, ...(reads && refused.tool ? { tool: refused.tool } : {}) } } : {}),
      ...(reads && conversation ? { conversation: { botId: conversation.botId, threadId: conversation.threadId } } : {}),
      ...(actions.length ? { actions } : {}),
      // The names are for who manages the bot; a path leaves the server for nobody.
      ...(actions.length && link.to.kind === "bot" && link.released.files ? { files: link.released.files.map((file) => file.name) } : {}),
      ...(readsExchange(link, viewer, facts) ? { exchange: true as const } : {}),
      ...(requestReader(link, viewer, facts) ? { history: true as const } : {}),
      ...(running ? { running } : {}),
    }];
  });
}

export interface OutsideViewDeps {
  facts: Pick<LinkFacts, "managesBot" | "personalOwner">;
  botName(botId: string): string | null;
  nameOfPerson(personId: string): string | null;
  botIds: readonly string[];
  apiOn(botId: string): boolean;
  agents: ReadonlyArray<{ botId: string; name: string; responsible: { name: string } | null; stopped?: boolean }>;
}

/** Security invariant: only who manages the bot (their own agent's, for a person) sees what enters by it, and only these
 * fields: no key, no conversation, nothing said, and never why one is stopped. */
export function outsideEntries(viewer: string, deps: OutsideViewDeps): OutsideEntry[] {
  return deps.botIds.flatMap((botId) => {
    const owner = deps.facts.personalOwner(botId);
    if (owner !== viewer && !deps.facts.managesBot(viewer, botId)) return [];
    const bot = owner === null ? deps.botName(botId) : deps.nameOfPerson(owner);
    if (bot === null) return [];
    return [
      ...(deps.apiOn(botId) ? [{ kind: "api" as const, botId, bot }] : []),
      ...deps.agents.filter((agent) => agent.botId === botId).map((agent) => ({
        kind: "agent" as const, botId, bot, name: agent.name, responsible: agent.responsible?.name ?? null,
        ...(agent.stopped ? { stopped: true as const } : {}),
      })),
    ];
  });
}
