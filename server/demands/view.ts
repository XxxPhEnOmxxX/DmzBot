// The one door to what a demand says (ADR 0036). Security invariants: a reader is given all of it only as the lines of
// work let them read its line (work-lines/access.ts), what it stands at when they may know the bot or the group works on
// something, and nothing otherwise; a personal bot's is its person's alone; a doubt gives nothing. What an operator
// reads of a line that is not theirs is on record before it is given, so a list tells them only that it is there.
import type { Demand, DemandActor, DemandAsk, DemandDetail, DemandOpened, DemandOutline, DemandParty, DemandRequester, DemandRow, DemandSeen, DemandsPage } from "../../shared/demands.ts";
import { isFollowed } from "../../shared/demands.ts";
import type { Asker, LineAccess } from "../work-lines/access.ts";
import { byUrgency } from "./rules.ts";
import type { DemandFilter, DemandStore } from "./store.ts";

export const DEMANDS_PAGE = 50;

/** `self`: the bot whose turn asks. Absent on the web. */
export interface DemandAsker extends Asker { self?: string }
export type DemandScope = { kind: "me" } | { kind: "bot" | "unit"; id: string };
/** `personal`: the person whose own bot it is. */
export interface DemandBot { name: string; unit: string | null; personal: string | null }

export interface DemandViewDeps {
  /** The name of the contact of a line; null: none is kept, or no longer. */
  contactName?(line: string): string | null;
  demands: Pick<DemandStore, "get" | "list" | "count" | "events" | "linksOf">;
  access: Pick<LineAccess, "allows" | "operates" | "reachLine">;
  /** Null: gone, or not to be shown. */
  bot(id: string): DemandBot | null;
  bots(): readonly (DemandBot & { id: string })[];
  /** An active person who uses this bot at any level, or manages it. */
  sees(person: string, bot: string): boolean;
  /** What an active person is to a living group: who answers for it, or for the structure, or one of its own. */
  group(person: string, unit: string): "manages" | "member" | null;
  /** The group and the living ones below it. */
  below(unit: string): string[];
  /** Whether nobody but this person reads this conversation. */
  privateTo(thread: string, person: string): boolean;
  /** The group whose room this conversation is of, when this bot leads it. */
  leadsHere(bot: string, thread: string): string | null;
  personName(key: string): string;
  /** What of it waits for this person's yes. */
  asks(demand: string, person: string): DemandAsk[];
}

export function createDemandView(deps: DemandViewDeps) {
  const { demands, access } = deps;
  /** The person at the screen; undefined for a turn, whoever it is for. */
  const atScreen = ({ person, bot, thread, self }: DemandAsker): string | undefined => (bot === undefined && thread === undefined && self === undefined ? person : undefined);
  const askedBy = ({ requester }: Demand): string | null => (requester.kind === "person" ? requester.ref : null);

  function knowsBot(person: string, id: string): boolean {
    const bot = deps.bot(id);
    if (!bot) return false;
    if (bot.personal !== null) return bot.personal === person;
    return deps.sees(person, id) || access.operates({ person }, id) || (bot.unit !== null && deps.group(person, bot.unit) !== null);
  }

  /** Whoever leads a group is told of its work, and that of its bots, in the group's own room. */
  function ledHere({ self, bot, thread }: DemandAsker, { unit, owner }: Demand): boolean {
    const led = self === undefined || bot !== undefined || thread === undefined ? null : deps.leadsHere(self, thread);
    const has = owner === null ? null : deps.bot(owner);
    return led !== null && (unit === led || (has !== null && has.personal === null && has.unit === led));
  }

  /** Security: a person's own bot tells them what is theirs with any bot, in a conversation that only they read. */
  function ownBotOf({ self, bot, thread, person }: DemandAsker): string | null {
    return self !== undefined && bot === undefined && thread !== undefined && person !== undefined && deps.bot(self)?.personal === person && deps.privateTo(thread, person) ? person : null;
  }

  function reading(who: DemandAsker, demand: Demand): "own" | "operator" | "outline" | null {
    const { owner, line, unit } = demand, mine = who.self !== owner ? ownBotOf(who) : null;
    // As they would read it on their own board, and nothing of who only happens to operate that bot.
    if (mine !== null && (askedBy(demand) === mine || demand.person === mine)) { const as = reading({ person: mine }, demand); return as === "operator" ? "outline" : as; }
    const person = atScreen(who), bot = owner === null ? null : deps.bot(owner);
    if (owner === null || line === null) {
      if (person !== undefined) return askedBy(demand) === person ? "own" : unit !== null && deps.group(person, unit) !== null ? "outline" : null;
      return who.self !== undefined && who.bot === undefined && unit !== null && (deps.bot(who.self)?.unit === unit || ledHere(who, demand)) ? "outline" : null;
    }
    if (!bot || (person !== undefined && bot.personal !== null && bot.personal !== person)) return null;
    // A room's conversation is of the line of each bot in it, and a turn is of one bot.
    if (who.self !== undefined && who.self !== owner) return ledHere(who, demand) ? "outline" : null;
    const as = access.allows(who, line, "read");
    if (as !== null) return as === "operator" ? "operator" : "own";
    return person !== undefined && (knowsBot(person, owner) || (unit !== null && deps.group(person, unit) !== null)) ? "outline" : null;
  }

  function outline(who: DemandAsker, demand: Demand): DemandOutline {
    const { id, label, status, owner, owes, person, version } = demand, reader = atScreen(who);
    return { view: "outline", id, label, status, owner: owner === null ? null : { id: owner, name: deps.bot(owner)?.name ?? "" }, version, ...(owes === "person" && reader !== undefined && person === reader ? { yours: true as const } : {}) };
  }
  /** Privacy: the contact's name is only for who operates the bot, who reads their conversation. */
  function named(who: DemandAsker, { reason, line, owner }: Demand): { who?: string } {
    const person = atScreen(who);
    if (reason !== "asked-to-stop" || person === undefined || line === null || owner === null || !access.operates({ person }, owner)) return {};
    const name = deps.contactName?.(line);
    return name ? { who: name } : {};
  }
  // Privacy: field by field, so that what is added to a demand is shown by nobody until it is written here.
  function row(who: DemandAsker, demand: Demand): DemandRow {
    const { title, need, owes, reason, urgent, dueAt, nextCheckAt, createdAt, updatedAt } = demand;
    return { ...outline(who, demand), view: "all", title, need, owes, reason, ...named(who, demand), urgent, dueAt, nextCheckAt, createdAt, updatedAt };
  }
  function listed(who: DemandAsker, demand: Demand): DemandSeen | null {
    const as = reading(who, demand);
    return as === null ? null : as === "own" ? row(who, demand) : { ...outline(who, demand), ...(as === "operator" ? { opens: true as const } : {}) };
  }

  const party = (one: DemandRequester | DemandActor): DemandParty => {
    const name = one.kind === "person" ? deps.personName(one.ref) : one.kind === "bot" ? deps.bot(one.ref)?.name ?? "" : "";
    return { kind: one.kind, ...(name ? { name } : {}) };
  };
  function detail(who: DemandAsker, demand: Demand): DemandDetail {
    const links = demands.linksOf(demand.id), parts = links.flatMap(({ kind, from, to }) => { const part = kind === "part" && to === demand.id ? demands.get(from) : undefined; return part ? [part] : []; });
    return {
      ...row(who, demand), quote: demand.quote, evidence: demand.evidence, answer: demand.answer ?? null, requester: party(demand.requester),
      person: demand.person === null ? null : deps.personName(demand.person), parts: { open: parts.filter(({ status }) => isFollowed(status)).length, total: parts.length },
      links: links.flatMap(({ kind, from, to }) => { const linked = demands.get(from === demand.id ? to : from), other = linked && listed(who, linked); return other ? [{ kind, from, to, other }] : []; }),
      events: demands.events(demand.id).map(({ kind, at, by, status }) => ({ kind, at, by: party(by), status })),
    };
  }

  return {
    /** What this reader may have of it. Records nothing: `open` gives it. */
    seen(who: DemandAsker, demand: Demand): "all" | "outline" | null {
      const as = reading(who, demand);
      return as === "own" || as === "operator" ? "all" : as;
    },
    /** Null: not there for them, or an operator's reading that could not be written down. */
    open(who: DemandAsker, id: string): DemandOpened | null {
      const demand = demands.get(id), as = demand ? reading(who, demand) : null, person = atScreen(who);
      if (!demand || as === null || (as === "operator" && !access.reachLine(who, demand.line!, "read").ok)) return null;
      const asks = person === undefined ? [] : deps.asks(id, person);
      return { ...(as === "outline" ? outline(who, demand) : detail(who, demand)), ...(asks.length ? { asks } : {}) };
    },
    /** Whether they would have it as an operator alone, across lines of work. */
    crosses: (who: DemandAsker, demand: Demand): boolean => reading(who, demand) === "operator",
    /** What is open that this turn may know of, the urgent and the earlier due first. Records nothing. */
    owedIn(who: DemandAsker): { demand: Demand; seen: DemandSeen }[] {
      const { self, thread } = who;
      if (self === undefined) return [];
      const led = thread === undefined || who.bot !== undefined ? null : deps.leadsHere(self, thread), own = { open: true, owner: self } as const;
      const all = led === null ? demands.list(own) : demands.list({ open: true, among: { units: [led], bots: [self, ...deps.bots().filter(({ id, unit, personal }) => id !== self && personal === null && unit === led).map(({ id }) => id)] } });
      const mine = ownBotOf(who);
      const more = mine === null ? [] : demands.list({ open: true, person: mine }).filter(({ owner }) => owner !== self);
      return (more.length ? [...all, ...more].sort(byUrgency) : all).flatMap((demand) => { const seen = listed(who, demand); return seen ? [{ demand, seen }] : []; });
    },
    /** Null: no such board for them. `closed`: what ended, in place of what is open. */
    boardOf(who: DemandAsker, scope: DemandScope, page: number, closed = false): DemandsPage | null {
      const person = atScreen(who), base = { open: !closed, shown: true as const };
      if (person === undefined) return null;
      const paged = (filter: DemandFilter): DemandsPage => ({
        demands: demands.list(filter, { limit: DEMANDS_PAGE, offset: page * DEMANDS_PAGE }).flatMap((demand) => listed(who, demand) ?? []), total: demands.count(filter),
      });
      if (scope.kind === "me") {
        const mine = demands.list({ ...base, person }).flatMap((demand) => listed(who, demand) ?? []);
        return { demands: mine.slice(page * DEMANDS_PAGE, (page + 1) * DEMANDS_PAGE), total: mine.length };
      }
      if (scope.kind === "bot") return knowsBot(person, scope.id) ? paged({ ...base, owner: scope.id }) : null;
      const as = deps.group(person, scope.id);
      if (as === null) return null;
      const units = as === "manages" ? deps.below(scope.id) : [scope.id];
      return paged({ ...base, among: { units, bots: deps.bots().filter(({ unit, personal }) => personal === null && unit !== null && units.includes(unit)).map(({ id }) => id) } });
    },
    atScreen,
    bot: deps.bot,
    group: deps.group,
    below: deps.below,
  };
}

export type DemandView = ReturnType<typeof createDemandView>;
