// The one door of reach (ADR 0023, item 1.4). It answers as server/host/personal-reach.ts does, over the same base rule
// (the audiences and the department rule) and calculated paths (a person's own DmzBot, the department bridge), plus what
// an active registered link adds. Every hand-off of the server goes through it.
// Security: what only a link reaches is answered in that link's own conversation (turn.ts), which asks the link again each
// time the work starts or reports back.
import { LINK_ABILITIES, type AgentLink, type LinkAbility, type LinkEnd, type LinkPolicy } from "../../shared/agent-link.ts";
import type { HandoffView } from "../coordinator.ts";
import type { PersonalReach } from "../host/personal-reach.ts";
import { canReach, peerName, reachablePeers, teamRuleRefusal, type RosterMember } from "../peer-roster.ts";
import { coveringLink, linkStatus, sameEnd, type LinkFacts } from "./policy.ts";

export interface ReachDeps {
  links(): readonly AgentLink[];
  policy(): LinkPolicy;
  facts: LinkFacts;
  /** A person's end names them by identity id; conversations are private to their key. */
  keyOfPerson(personId: string): string | null;
  privateTo(threadId: string): string | null;
  /** No routine, webhook, relay or guest drives this conversation now. */
  personBehind(botId: string, threadId: string): boolean;
  /** With no person behind: the automation's mandate names this agent (host/mandate.ts `askPeer`). Absent: it never does. */
  mayAsk?(botId: string, threadId: string, target: { id: string; name: string }): boolean;
  /** The link a conversation answers, when it is one of turn.ts. */
  linkIdOf(threadId: string): string | null;
  now?: () => number;
}

const linkOver = (target: RosterMember) =>
  `The link to ${peerName(target.name)} no longer allows this, so nothing came back. Tell the person in one plain sentence.`;

const endsOf = (bot: RosterMember, person: string | null): LinkEnd[] =>
  [{ kind: "bot", id: bot.id }, ...(person ? [{ kind: "person" as const, id: person }] : [])];

export function createReach(personal: PersonalReach, deps: ReachDeps) {
  const clock = () => deps.now?.() ?? Date.now();
  /** The ends of a shared bot's own group now: all of its bots, and its coordinator when this is the one. */
  const groupBotEnds = (bot: RosterMember): LinkEnd[] => {
    const group = deps.facts.botGroup(bot.id);
    if (!group) return [];
    const scopes = group.coordinates ? ["bots-coordinator" as const, "bots-all" as const] : ["bots-all" as const];
    return scopes.map((scope) => ({ kind: "group" as const, id: group.id, scope }));
  };
  /** The ends a bot asks as: itself, its person, for a person's own agent the people of each group they are in now, and
   * for a shared bot its group's bots. */
  const askingEnds = (bot: RosterMember): LinkEnd[] => {
    const owner = deps.facts.personalOwner(bot.id);
    return [...endsOf(bot, owner), ...(owner ? deps.facts.groupsOf(owner).map((id) => ({ kind: "group" as const, id, scope: "people" as const })) : []), ...groupBotEnds(bot)];
  };
  /** The ends a bot is asked as: itself, its person and its group's bots. */
  const answeringEnds = (bot: RosterMember): LinkEnd[] => [...endsOf(bot, deps.facts.personalOwner(bot.id)), ...groupBotEnds(bot)];
  /** A person's own agent speaks only from their private chats. */
  const speaksHere = (from: RosterMember, threadId: string): boolean => {
    const owner = deps.facts.personalOwner(from.id);
    return !owner || deps.privateTo(threadId) === deps.keyOfPerson(owner);
  };
  /** A registered link that would let `from` ask `target` for `ability` (any of them when unnamed), whoever asks. None
   * from a conversation that answers a link (ADR 0023, item 1.5). */
  const registered = (from: RosterMember, target: RosterMember, threadId: string | null, ability?: LinkAbility): AgentLink | null => {
    if (from.id === target.id || target.hidden) return null;
    const links = deps.links();
    // No conversation: what the bot could ask at all, for the mandate's screen.
    if (!links.length || teamRuleRefusal(from, target) || (threadId !== null && !speaksHere(from, threadId))) return null;
    const policy = deps.policy(), now = clock(), servingLink = threadId !== null && deps.linkIdOf(threadId) !== null;
    for (const asking of askingEnds(from)) {
      for (const answering of answeringEnds(target)) {
        for (const wanted of ability ? [ability] : LINK_ABILITIES) {
          const link = coveringLink(links, { from: asking, to: answering, ability: wanted }, deps.facts, policy, now, { servingLink });
          if (link) return link;
        }
      }
    }
    return null;
  };
  /** The link this turn may use: a person is behind it, or the automation's mandate names the other agent. */
  const covering = (from: RosterMember, target: RosterMember, threadId: string, ability?: LinkAbility): AgentLink | null => {
    const link = registered(from, target, threadId, ability);
    return link && (deps.personBehind(from.id, threadId) || deps.mayAsk?.(from.id, threadId, target) === true) ? link : null;
  };
  const linked = (from: RosterMember, target: RosterMember, threadId: string): boolean => covering(from, target, threadId) !== null;
  /** Reached by a registered link and by nothing else. */
  const byLink = (from: RosterMember, target: RosterMember, threadId: string): boolean =>
    linked(from, target, threadId) && !canReach(from, target) && !personal.reaches(from, target, threadId) && !personal.crossDepartment(from, target);
  const listed = (from: RosterMember, target: RosterMember, threadId: string): boolean =>
    personal.listed(from, target, threadId) || linked(from, target, threadId);

  return {
    ...personal,
    byLink,
    listed,
    linkable: <T extends RosterMember>(from: RosterMember, bots: readonly T[]): T[] =>
      bots.filter((bot) => !canReach(from, bot) && registered(from, bot, null) !== null),
    hasLink: (from: RosterMember, target: RosterMember, threadId: string): boolean => registered(from, target, threadId) !== null,
    /** The link this work goes through when nothing else reaches `target`: the one that lets this kind of request
     * through, else any, so the refusal names what is not allowed. */
    linkFor(from: RosterMember, target: RosterMember, threadId: string, mode: "consult" | "work" | "notify"): AgentLink | null {
      if (!byLink(from, target, threadId)) return null;
      return covering(from, target, threadId, mode === "consult" ? "ask" : mode) ?? covering(from, target, threadId);
    },
    /** For work placed in a link's conversation, whether its link still holds: null while it does, else why nothing
     * moves; undefined for any other work. */
    linkProblem(from: RosterMember, target: RosterMember, fromThreadId: string, node: Pick<HandoffView, "threadId"> & Partial<Pick<HandoffView, "id">>): string | null | undefined {
      const id = node.id === undefined ? null : deps.linkIdOf(node.threadId);
      if (id === null) return undefined;
      const link = deps.links().find((one) => one.id === id);
      const among = (end: LinkEnd, ends: LinkEnd[]) => ends.some((one) => sameEnd(one, end));
      const holds = link !== undefined && linkStatus(link, deps.facts, deps.policy(), clock()).status === "active"
        && among(link.from, askingEnds(from))
        && among(link.to, answeringEnds(target))
        && speaksHere(from, fromThreadId) && !teamRuleRefusal(from, target);
      return holds ? null : linkOver(target);
    },
    /** A linked bot is named only in the conversation whose link reaches it. */
    hides: (from: RosterMember, target: RosterMember, threadId?: string): boolean =>
      personal.hides(from, target) && !(threadId !== undefined && linked(from, target, threadId)),
    reaches: (from: RosterMember, target: RosterMember, threadId: string): boolean =>
      personal.reaches(from, target, threadId) || linked(from, target, threadId),
    peers<T extends RosterMember>(bots: readonly T[], from: RosterMember, threadId: string): T[] {
      return reachablePeers(bots, from, (bot) => listed(from, bot, threadId));
    },
    carries: (from: RosterMember, target: RosterMember, fromThreadId: string, node: Parameters<PersonalReach["carries"]>[3]): boolean =>
      personal.carries(from, target, fromThreadId, node) || (node.id === undefined && byLink(from, target, fromThreadId)),
    refusal: (from: RosterMember, target: RosterMember, threadId: string): string | null =>
      byLink(from, target, threadId) ? null : personal.refusal(from, target, threadId),
  };
}

export type Reach = ReturnType<typeof createReach>;
