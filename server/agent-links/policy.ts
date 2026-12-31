// The rules of the links between agents (ADR 0023, items 2 and 3): who speaks for an end, who grants, and how a link
// stands now. Pure: what it needs to know about people, bots and groups is handed in.
import { LINK_ABILITIES, type AgentLink, type LinkAbility, type LinkEnd, type LinkPolicy, type LinkStanding, type Released } from "../../shared/agent-link.ts";

export interface LinkFacts {
  personActive(personId: string): boolean;
  isAdmin(personId: string): boolean;
  /** The person whose own agent this bot is, or null for a shared one. */
  personalOwner(botId: string): string | null;
  /** Who manages a shared bot that exists. */
  managesBot(personId: string, botId: string): boolean;
  leadsGroup(personId: string, groupId: string): boolean;
  /** Whether this active person is a responsible of the group or of one above it: never by a permission. */
  answersFor(personId: string, groupId: string): boolean;
  /** Who is active and responsible for the group, or, when it has nobody, for the nearest one above that has. */
  responsiblesOf(groupId: string): readonly string[];
  /** The group exists and is not archived. */
  groupLives(groupId: string): boolean;
  /** The groups whose people this person is one of, now. */
  groupsOf(personId: string): readonly string[];
  groupHasCoordinator(groupId: string): boolean;
  /** The group a shared bot is in, its own and none above, and whether it is the bot that coordinates it. */
  botGroup(botId: string): { id: string; coordinates: boolean } | null;
  /** Whether the person still has everything released in their name. */
  holds(personId: string, released: Released): boolean;
}

export function controls(facts: LinkFacts, person: string, end: LinkEnd): boolean {
  if (end.kind === "person") return end.id === person;
  if (end.kind === "group") return facts.leadsGroup(person, end.id);
  const owner = facts.personalOwner(end.id);
  return owner ? owner === person : facts.managesBot(person, end.id);
}

/** The ends of a link from one group's bots to another's. Its one direction is decided here, for the agent and the
 * web alike: the first asks the second, and the other way round is another link. */
export function groupPair(askingId: string, askedId: string, allBots?: boolean): { from: LinkEnd; to: LinkEnd } {
  const scope = allBots ? "bots-all" as const : "bots-coordinator" as const;
  return { from: { kind: "group", id: askingId, scope }, to: { kind: "group", id: askedId, scope } };
}

/** The owner of who answers grants (Q783). */
export const grants = (facts: LinkFacts, person: string, to: LinkEnd): boolean => controls(facts, person, to);

/** Whose agent an end is, when it is one person's. */
export const ownerOf = (facts: LinkFacts, end: LinkEnd): string | null =>
  end.kind === "person" ? end.id : end.kind === "bot" ? facts.personalOwner(end.id) : null;

/** Both ends are one person's own agent; the people of a group ask with their own. */
export const betweenPersonal = (facts: LinkFacts, from: LinkEnd, to: LinkEnd): boolean =>
  ownerOf(facts, to) !== null && (ownerOf(facts, from) !== null || (from.kind === "group" && from.scope === "people"));

/** What a link between these ends may let, whatever is recorded in it (2026-12-27-88, U5): between two people's own
 * agents only telling and asking, and nothing of either is released. Asked by who records a link and by who uses it. */
export const allowedBetween = (facts: LinkFacts, from: LinkEnd, to: LinkEnd): { can: readonly LinkAbility[]; releases: boolean } =>
  (betweenPersonal(facts, from, to) ? { can: ["notify", "ask"], releases: false } : { can: LINK_ABILITIES, releases: true });

export function isGoverned(facts: LinkFacts, from: LinkEnd, to: LinkEnd): boolean {
  if (from.kind === "group" && to.kind === "group") return true;
  const asking = ownerOf(facts, from);
  const answering = ownerOf(facts, to);
  // A group's people are other people's agents, whoever's agent they ask.
  if (from.kind === "group" && from.scope === "people") return answering !== null;
  return asking !== null && answering !== null && asking !== answering;
}

/** Whether the reader of a link of the administration may still be who reads it: active, and of a group still answering
 * for it. */
export function stillReads(link: AgentLink, facts: LinkFacts): boolean {
  const reader = link.readerId;
  if (reader === null) return false;
  return link.to.kind === "group" ? facts.answersFor(reader, link.to.id) : facts.personActive(reader);
}

/** Who would read the answering conversation of a link of the administration: the owner of who answers, or, of a group,
 * someone responsible for it. Never who made it (ADR 0038, item 2). */
export function readerOf(facts: LinkFacts, to: LinkEnd, ...never: (string | null)[]): string | null {
  return to.kind === "group" ? facts.responsiblesOf(to.id).find((one) => !never.includes(one)) ?? null : ownerOf(facts, to);
}

/** Who reads it once `person` takes it over: who reads it now, while they still may. */
export function takeOverReader(link: AgentLink, facts: LinkFacts, person: string): string | null {
  return stillReads(link, facts) ? link.readerId : readerOf(facts, link.to, link.requestedBy, link.madeBy, person);
}

/** Whether who granted the link may no longer grant it: it waits for another who may (links.ts, `accept`). */
export function lostGrant(link: AgentLink, facts: LinkFacts): boolean {
  const by = link.grantedBy;
  if (by === null) return false;
  if (!facts.personActive(by)) return true;
  // One of the administration rests on the permission of who made it, not on anything of their own (ADR 0038, item 5).
  if (link.origin === "agreed") return !(grants(facts, by, link.to) && facts.holds(by, link.released));
  return !(facts.isAdmin(by) && stillReads(link, facts));
}

export function linkStatus(link: AgentLink, facts: LinkFacts, policy: LinkPolicy, now: number): LinkStanding {
  if (link.state === "ended") return { status: "ended" };
  if (link.expiresAt !== null && link.expiresAt <= now) return { status: "expired" };
  if (link.grantedBy === null) return { status: "pending", reason: "awaiting-grant" };
  if (isGoverned(facts, link.from, link.to)) {
    if (policy === "nobody") return { status: "paused", reason: "policy" };
    if (policy === "admin" && link.adminBy === null) return { status: "pending", reason: "awaiting-admin" };
  }
  if (link.fromPausedBy !== null || link.toPausedBy !== null) return { status: "paused", reason: "paused" };
  if ([link.from, link.to].some((end) => end.kind === "group" && !facts.groupLives(end.id))) return { status: "paused", reason: "no-group" };
  const idle = [link.from, link.to].some((end) => end.kind === "group" && end.scope === "bots-coordinator" && !facts.groupHasCoordinator(end.id));
  if (idle) return { status: "paused", reason: "no-coordinator" };
  const { can } = allowedBetween(facts, link.from, link.to);
  if (!link.can.some((ability) => can.includes(ability))) return { status: "paused", reason: "personal" };
  if (lostGrant(link, facts)) return { status: "paused", reason: "grantor" };
  return { status: "active" };
}

const within = <T>(next: readonly T[] | undefined, current: readonly T[] | undefined) => (next ?? []).every((value) => current?.includes(value));
const noHigher = (next: number | null, current: number | null) => current === null || (next !== null && next <= current);

/** How many times one request may go through a link that names no limit, where the installation set none either. */
export const LINK_ROUNDS = 4;

/** Whether `next` allows nothing `current` did not: what either side may do at once. Another mode never counts.
 * `rounds`: the installation's, which a link that keeps no number holds; with none kept is not without a limit. */
export function onlyNarrows(current: AgentLink, next: AgentLink, rounds: number): boolean {
  return next.mode === current.mode
    && within(next.can, current.can)
    && within(next.released.sources, current.released.sources)
    && within(next.released.classes, current.released.classes)
    && within(next.released.recipients, current.released.recipients)
    && within(next.released.files?.map((file) => file.path), current.released.files?.map((file) => file.path))
    && (next.maxRounds ?? rounds) <= (current.maxRounds ?? rounds)
    && noHigher(next.expiresAt, current.expiresAt);
}

export const sameEnd = (a: LinkEnd, b: LinkEnd) => a.kind === b.kind && a.id === b.id && (a.kind !== "group" || (b.kind === "group" && a.scope === b.scope));
export const sameDirection = (link: AgentLink, from: LinkEnd, to: LinkEnd) => sameEnd(link.from, from) && sameEnd(link.to, to);

/** The active link that lets `from` ask `to` for this, matched on the ends as registered. A turn that is itself answering
 * a link reaches nobody through one (ADR 0023, item 1.5). */
export function coveringLink(
  links: readonly AgentLink[],
  request: { from: LinkEnd; to: LinkEnd; ability: LinkAbility },
  facts: LinkFacts,
  policy: LinkPolicy,
  now: number,
  turn: { servingLink?: boolean } = {},
): AgentLink | null {
  if (turn.servingLink) return null;
  return links.find((link) => sameDirection(link, request.from, request.to)
    && link.can.includes(request.ability)
    && allowedBetween(facts, link.from, link.to).can.includes(request.ability)
    && linkStatus(link, facts, policy, now).status === "active") ?? null;
}
