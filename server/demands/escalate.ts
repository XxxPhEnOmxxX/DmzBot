// What a bot of a group cannot settle goes up to the bot that reaches a person (R6 Q3): a demand of its own in that bot,
// which the first one waits for. One step up and no more. Privacy: what goes up is the kind, the state and the reason;
// what is missing only when the guard of the line lets it leave.
import { type Demand, type DemandActor, type DemandCause, isClosed, isFollowed, type NewDemand, type RootLine } from "../../shared/demands.ts";
import type { DemandStore } from "./store.ts";

export interface EscalateDeps {
  /** The resource bot of this bot's group, whom it asks and the line of the two; null for none. */
  resourceOf(bot: string): { bot: string; person: string; line: string } | null;
  automationOf(demand: Demand): string | undefined;
  /** What is missing, when it may leave the line; `outside`: written after content from outside was read. */
  need(demand: Demand): { text: string; outside: boolean } | null;
  /** In the language of the person asked. */
  title(of: { bot: string; person: string; cause: DemandCause; label: string }): string;
}

export interface EscalateHost extends EscalateDeps {
  demands: DemandStore;
  now(): number;
  quietUntil(person: string, at: number): number | null;
  rootLine(demand: Demand): RootLine | null;
  /** The first demand goes on, with what was answered in `from`. */
  resume(demand: Demand, from: Demand): void;
  stall(demand: Demand): void;
  cancel(demand: Demand): void;
  opened(): void;
}

/** Its own bot already asked its person of it: the same person is not asked again by another. */
const ASKED: ReadonlySet<DemandCause> = new Set(["question", "no-answer", "authorization"]);
const SERVER: DemandActor = { kind: "server" };

/** Why its bot cannot go on alone; null when it can. */
export function troubleOf({ status, reason }: Demand): DemandCause | null {
  if (status === "authorization") return "authorization";
  if (status === "stalled") return reason;
  return isFollowed(status) && reason === "failure" ? "failure" : null;
}

export function createEscalation(host: EscalateHost) {
  const { demands, now } = host;
  const childrenOf = (id: string): Demand[] => demands.linksOf(id).flatMap(({ kind, from, to }) => {
    const child = kind === "depends" && from === id ? demands.get(to) : undefined;
    return child?.raised ? [child] : [];
  });
  /** Those that wait for this one, while they still need it. */
  const waitingFor = (child: string): Demand[] => demands.linksOf(child).flatMap(({ kind, from, to }) => {
    const one = kind === "depends" && to === child ? demands.get(from) : undefined;
    return one && !one.raised && (troubleOf(one) !== null || (one.status === "waiting" && one.reason === "depends")) ? [one] : [];
  });
  /** Those whose words are in this one: what went up and came back, or, in what went up, what was said to be missing. */
  const quotedIn = ({ id, raised, need }: Demand): Demand[] => (raised
    ? need === "" ? [] : demands.linksOf(id).flatMap(({ kind, from, to }) => { const one = kind === "depends" && to === id ? demands.get(from) : undefined; return one && !one.raised ? [one] : []; })
    : childrenOf(id).filter(({ status }) => isClosed(status) && status !== "cancelled"));
  const openChild = (id: string): Demand | undefined => childrenOf(id).find(({ status }) => !isClosed(status));
  /** The person who may say yes is still asked for it, whatever becomes of the other. */
  const stallWith = (demand: Demand): void => { if (isFollowed(demand.status) && demand.status !== "authorization") host.stall(demand); };

  /** The id of the demand it waits for in the resource bot; null when it goes nowhere. */
  function escalate(demand: Demand): string | null {
    const cause = troubleOf(demand), { owner } = demand;
    if (cause === null || owner === null || demand.raised) return null;
    const held = openChild(demand.id), to = host.resourceOf(owner);
    if (to && ASKED.has(cause) && demand.person === to.person) {
      if (held && waitingFor(held.id).every(({ id }) => id === demand.id)) host.cancel(held);
      return null;
    }
    if (held) {
      // One that went up before the person asked for no more is told so, unless others wait for it too.
      if (cause === "asked-to-stop" && held.raised!.cause !== cause && waitingFor(held.id).every(({ id }) => id === demand.id)) {
        demands.update(held.id, held.version, { raised: { ...held.raised!, cause } }, { kind: "updated", at: now(), by: SERVER });
      }
      return held.id;
    }
    if (!to || to.bot === owner) return null;
    const by = host.automationOf(demand), linked = { kind: "linked" as const, at: now(), by: SERVER };
    const same = by === undefined ? undefined : demands.list({ open: true, owner: to.bot }).find(({ raised }) => raised?.by === by && raised.cause === cause);
    if (same) {
      demands.update(same.id, same.version, { raised: { ...same.raised!, count: same.raised!.count + 1 } }, { ...linked, kind: "updated" });
      demands.link(demand.id, same.id, "depends", linked);
      if (same.status === "stalled") stallWith(demand);
      return same.id;
    }
    const need = host.need(demand);
    const child: NewDemand = {
      line: to.line, owner: to.bot, unit: null, requester: { kind: "bot", ref: owner },
      // Security: nobody asked for this in person, and words written after reading outside content keep that mark.
      origin: { kind: "outside", source: need?.outside ? "webhook" : "peer" }, rootLine: host.rootLine(demand),
      raised: { bot: owner, cause, count: 1, ...(by === undefined ? {} : { by }) }, owes: "bot", person: to.person,
      title: host.title({ bot: owner, person: to.person, cause, label: demand.label }), need: need?.text ?? "", label: demand.label, status: "active", reason: null,
      urgent: demand.urgent, dueAt: demand.dueAt, nextCheckAt: host.quietUntil(to.person, now()) ?? now(), asked: 0, askedAt: null, idleWakes: 0, quote: "", evidence: "",
    };
    const made = demands.insert(child, { kind: "opened", at: now(), by: SERVER });
    demands.link(demand.id, made.id, "depends", linked);
    host.opened();
    return made.id;
  }

  return {
    escalate,
    childrenOf,
    quotedIn,
    /** Its bot or its conversation was deleted, and with it what was waited for there. */
    forgotten(): void {
      for (const one of demands.list({ open: true })) if (one.raised && waitingFor(one.id).length === 0) host.cancel(one);
    },
    /** Follows every written change of a demand, of either end. */
    changed(before: Demand, next: Demand): void {
      if (next.raised) {
        if (next.status === "stalled" && before.status !== "stalled") for (const one of waitingFor(next.id)) stallWith(one);
        if (isClosed(next.status) && next.status !== "cancelled" && !isClosed(before.status)) for (const one of waitingFor(next.id)) host.resume(one, next);
        return;
      }
      const trouble = troubleOf(next);
      if (trouble !== null) { if (trouble !== troubleOf(before)) escalate(next); return; }
      if (troubleOf(before) === null && !isClosed(next.status)) return;
      const child = openChild(next.id);
      if (child && waitingFor(child.id).length === 0) host.cancel(child);
    },
  };
}

export type Escalation = ReturnType<typeof createEscalation>;
