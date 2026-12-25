// Who sees which links between agents, and what of each (2026-12-13-14, L5a). Security invariant: a side of a link sees
// its structure (a group's member counts as one, without what happened on it), who administers sees every link's
// structure, anyone else sees nothing of it; the conversation and the
// name of a refused tool go only to who granted the link, who reads that conversation anyway.
import type { AgentLink, LinkEnd, LinkPolicy } from "../../shared/agent-link.ts";
import type { LinkView, LinkViewEnd, LinkWebAction } from "../../shared/agent-link-view.ts";
import { appsReleased } from "./apps.ts";
import { controls, grants, linkStatus, type LinkFacts } from "./policy.ts";

export interface LinkViewDeps {
  facts: LinkFacts;
  policy: LinkPolicy;
  /** Rounds per request of a link that names none. */
  rounds: number;
  now: number;
  nameOfPerson(personId: string): string | null;
  botName(botId: string): string | null;
  groupName(groupId: string): string | null;
  conversation(link: AgentLink): { botId: string; threadId: string; lastAt?: number } | null;
  refusals(linkId: string): { count: number; lastAt: number; tool?: string } | null;
}

/** Security invariant (Q793): between people's agents the web does nothing, not even undo. It pauses, resumes and undoes
 * only a link that asks a shared bot, for who manages that bot. The route refuses whatever is not offered here. */
export function webActions(link: AgentLink, viewer: string, facts: LinkFacts): LinkWebAction[] {
  if (link.state === "ended" || link.to.kind !== "bot" || facts.personalOwner(link.to.id) !== null || !facts.managesBot(viewer, link.to.id)) return [];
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
    if (end.kind === "external") return { kind: end.kind, name: end.id, mine };
    const member = end.kind === "group" && end.scope === "people" && facts.groupsOf(viewer).includes(end.id);
    return { kind: end.kind, name: deps.groupName(end.id) ?? "?", mine, ...(member ? { member: true as const } : {}) };
  };
  const administers = facts.isAdmin(viewer);
  return links.flatMap((link) => {
    if (link.state === "ended") return [];
    const from = endOf(link.from);
    // A group's member sees the link they may ask through, never what the other members asked over it.
    const side = controls(facts, viewer, link.from) || controls(facts, viewer, link.to) || grants(facts, viewer, link.from, link.to);
    const party = side || from.member === true;
    if (!party && !administers) return [];
    const granted = link.grantedBy === viewer;
    const onlyMember = !side && !administers;
    const conversation = onlyMember ? null : deps.conversation(link);
    const refused = onlyMember ? null : deps.refusals(link.id);
    const actions = webActions(link, viewer, facts);
    return [{
      id: link.id, from, to: endOf(link.to), side: party ? "mine" as const : "network" as const,
      can: link.can, reads: appsReleased(link.released), rounds: link.maxRounds ?? deps.rounds, expiresAt: link.expiresAt,
      standing: linkStatus(link, facts, deps.policy, deps.now),
      ...(conversation?.lastAt === undefined ? {} : { lastUsedAt: conversation.lastAt }),
      ...(refused ? { refusals: { count: refused.count, lastAt: refused.lastAt, ...(granted && refused.tool ? { tool: refused.tool } : {}) } } : {}),
      ...(granted && conversation ? { conversation: { botId: conversation.botId, threadId: conversation.threadId } } : {}),
      ...(actions.length ? { actions } : {}),
    }];
  });
}
