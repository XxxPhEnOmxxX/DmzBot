// The one door of reach (ADR 0023, item 1.4). It answers as server/host/personal-reach.ts does, over the same base rule
// (the audiences and the department rule) and calculated paths (a person's own DmzBot, the department bridge), plus what
// an active registered link adds. Every hand-off of the server goes through it.
// Security: until the conversation that answers a link exists (the next slice), what only a link reaches is named and
// never sent to.
import { LINK_ABILITIES, type AgentLink, type LinkEnd, type LinkPolicy } from "../../shared/agent-link.ts";
import type { PersonalReach } from "../host/personal-reach.ts";
import { canReach, peerName, reachablePeers, teamRuleRefusal, type RosterMember } from "../peer-roster.ts";
import { coveringLink, type LinkFacts } from "./policy.ts";

export interface ReachDeps {
  links(): readonly AgentLink[];
  policy(): LinkPolicy;
  facts: LinkFacts;
  /** A person's end names them by identity id; conversations are private to their key. */
  keyOfPerson(personId: string): string | null;
  privateTo(threadId: string): string | null;
  /** No routine, webhook, relay or guest drives this conversation now. */
  personBehind(botId: string, threadId: string): boolean;
  now?: () => number;
}

const linkNotYet = (target: RosterMember) =>
  `${peerName(target.name)} is linked, but work through a link can't be sent yet, so nothing was sent. Tell the person in one plain sentence.`;

export function createReach(personal: PersonalReach, deps: ReachDeps) {
  /** A registered link that lets this turn ask `target`. A person's own agent speaks only from their private chats, and
   * no link is used without a person behind the turn. */
  const linked = (from: RosterMember, target: RosterMember, threadId: string): boolean => {
    if (from.id === target.id || target.hidden) return false;
    const links = deps.links();
    if (!links.length || !deps.personBehind(from.id, threadId) || teamRuleRefusal(from, target)) return false;
    const owner = deps.facts.personalOwner(from.id);
    if (owner && deps.privateTo(threadId) !== deps.keyOfPerson(owner)) return false;
    const endsOf = (bot: RosterMember, person: string | null): LinkEnd[] =>
      [{ kind: "bot", id: bot.id }, ...(person ? [{ kind: "person" as const, id: person }] : [])];
    const policy = deps.policy(), now = deps.now?.() ?? Date.now();
    return endsOf(from, owner).some((asking) => endsOf(target, deps.facts.personalOwner(target.id)).some((answering) =>
      LINK_ABILITIES.some((ability) => coveringLink(links, { from: asking, to: answering, ability }, deps.facts, policy, now) !== null)));
  };
  /** Reached by a registered link and by nothing else. */
  const byLink = (from: RosterMember, target: RosterMember, threadId: string): boolean =>
    linked(from, target, threadId) && !canReach(from, target) && !personal.reaches(from, target, threadId) && !personal.crossDepartment(from, target);
  const linkRefusal = (from: RosterMember, target: RosterMember, threadId: string): string | null =>
    byLink(from, target, threadId) ? linkNotYet(target) : null;
  const listed = (from: RosterMember, target: RosterMember, threadId: string): boolean =>
    personal.listed(from, target, threadId) || linked(from, target, threadId);

  return {
    ...personal,
    byLink,
    linkRefusal,
    listed,
    /** A linked bot is named only in the conversation whose link reaches it. */
    hides: (from: RosterMember, target: RosterMember, threadId?: string): boolean =>
      personal.hides(from, target) && !(threadId !== undefined && linked(from, target, threadId)),
    reaches: (from: RosterMember, target: RosterMember, threadId: string): boolean =>
      personal.reaches(from, target, threadId) || linked(from, target, threadId),
    peers<T extends RosterMember>(bots: readonly T[], from: RosterMember, threadId: string): T[] {
      return reachablePeers(bots, from, (bot) => listed(from, bot, threadId));
    },
    refusal: (from: RosterMember, target: RosterMember, threadId: string): string | null =>
      linkRefusal(from, target, threadId) ?? personal.refusal(from, target, threadId),
    handOnProblem: (from: RosterMember, target: RosterMember, threadId: string, generation: string): string | undefined =>
      linkRefusal(from, target, threadId) ?? personal.handOnProblem(from, target, threadId, generation),
    checkHandOn(from: RosterMember, target: RosterMember, fromThreadId: string, opener: string | undefined, answering?: { threadId?: string }): void {
      const refused = linkRefusal(from, target, fromThreadId);
      if (refused) throw new Error(refused);
      personal.checkHandOn(from, target, fromThreadId, opener, answering);
    },
  };
}

export type Reach = ReturnType<typeof createReach>;
