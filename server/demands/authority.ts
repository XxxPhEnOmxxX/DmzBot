// With whose authority a bot acts in a turn the server woke it for, and who may say yes to what waits (ADR 0036).
// Security invariants: nothing here grants or keeps a permission, every answer is worked out as it is asked; a yes is one
// action's, once, and only from whoever that action waits for.
import type { ActionAsk, TurnRef } from "../../shared/mandate.ts";
import { type Demand, type DemandAsk, isClosed } from "../../shared/demands.ts";
import type { OutboundPolicy } from "../../shared/outbound.ts";
import type { DemandWork, MandateHost } from "../host/mandate.ts";
import type { Wake } from "../host/turn-actor.ts";
import { sendsWithoutAsking } from "../outbound-hold.ts";
import { movesMoney } from "../risk-gate.ts";
import type { DemandLifecycle } from "./lifecycle.ts";
import type { Answered } from "./wake-prompt.ts";

export interface CardRules {
  /** The conversation read outside content (ADR 0022). */
  outside: boolean;
  outbound?: OutboundPolicy;
  fullAccess: boolean;
}

const PUBLISHES: ReadonlySet<string> = new Set(["publish_app", "share"]);
/** What a rule that sends without asking lets through after outside content too (host/held-actions.ts). */
const SENDS: ReadonlySet<string> = new Set([...PUBLISHES, "message_person", "post_to_room"]);

/** Whether this call would open a card with the person there: the rules of outbound-hold.ts and host/held-actions.ts. What
 * the engine itself asks is not told here (mandate-requests.ts inPlaceOfCard). */
export function opensCard({ cls, tool, server }: Pick<ActionAsk, "cls" | "tool" | "server">, { outside, outbound, fullAccess }: CardRules): boolean {
  if (cls === "native") return false;
  const sends = cls === "send-pay";
  if (server === "composio" || server === "email") {
    const opaque = tool === "COMPOSIO_PROXY_EXECUTE";
    if (!sends) return outside;
    return (outside && (opaque || movesMoney(tool) || outbound === undefined)) || sendsWithoutAsking(outbound, fullAccess, opaque) === null;
  }
  const own = server !== undefined && server !== "agents", free = outbound !== undefined && sendsWithoutAsking(outbound, true, false) !== null;
  if (outside) return !(sends && free && (own ? !movesMoney(`mcp__own__${tool}`) : SENDS.has(tool)));
  return outbound !== undefined && !free && (own || (sends && PUBLISHES.has(tool)));
}

export interface DemandAuthorityDeps {
  life(): Pick<DemandLifecycle, "demands" | "demandsOfTurn" | "owed" | "askedYes" | "needsPerson" | "authorized" | "wordsLost"> | undefined;
  /** The first execution of the tree this one is in. */
  rootOf(run: string): string | undefined;
  /** The channel or automation that a line of work is of. */
  sourceOf(line: string): string | null;
  automation(id: string): boolean;
  /** host/turn-actor.ts. */
  woken(thread: string, generation: string): boolean;
  /** The person it is for has an account and still reaches the bot, or the room. */
  may(demand: Demand): boolean;
  where(turn: TurnRef): CardRules;
  /** Tells the conversation what waits. `unknown`: only because nothing tells what was read before a conversation of it was
   * started fresh or deleted. */
  show(turn: TurnRef, what: string, unknown: boolean): void;
  /** Something was refused because no person and no automation is behind this demand. */
  alone(demand: Demand): void;
  mandates: Pick<MandateHost, "pendings" | "answer" | "told" | "onSettled">;
}

export type Authorized = { ok: true } | { ok: false; refused: "not-waiting" | "not-yours" };

export function createDemandAuthority(deps: DemandAuthorityDeps) {
  const { mandates } = deps;
  const get = (id: string): Demand | undefined => deps.life()?.demands.get(id);
  const asked = (id: string) => mandates.pendings().filter(({ subject, demands }) => subject.kind === "demand" && (demands ?? [subject.id]).includes(id));

  /** The automation whose mandate this demand has; none for a person's. The one place that says so: a cut by where the text
   * came from (a messenger, 2026-12-27-84) goes here. Security: read from the execution it began in, never from its
   * links, which people and bots may make. */
  function automationOf(demand: Demand): string | undefined {
    const { origin, requester } = demand, known = (id: string | null | undefined) => (id && deps.automation(id) ? id : undefined);
    if (origin.kind === "person") return undefined;
    if (demand.automation !== undefined) return known(demand.automation);
    if (origin.kind === "routine") return known(origin.ref);
    if (requester.kind === "channel") return known(deps.sourceOf(requester.ref));
    if (requester.kind === "routine") return known(requester.ref);
    const life = deps.life(), first = life?.demands.runsOf(demand.id)[0], root = first === undefined ? undefined : deps.rootOf(first);
    const above = root === undefined || root === first ? undefined : life!.demands.demandsOfRun(root).find(({ id }) => id !== demand.id);
    return above && (above.automation !== undefined || above.requester.kind !== "bot") ? automationOf(above) : undefined;
  }

  function source(turn: TurnRef): DemandWork | undefined {
    if (!deps.woken(turn.threadId, turn.generation)) return undefined;
    const life = deps.life(), all = (life?.demandsOfTurn(turn.threadId) ?? []).filter((id) => get(id)?.owner === turn.botId), ids = life?.owed(all) ?? [];
    const demand = ids[0] === undefined ? undefined : get(ids[0]);
    let unknown = false;
    return {
      ids, person: demand?.person ?? null,
      stands: () => demand !== undefined && deps.may(demand),
      opensCard(action) {
        const where = deps.where(turn), opens = opensCard(action, where);
        unknown = opens && !opensCard(action, { ...where, outside: false }) && ids.some((id) => life!.wordsLost(id));
        return opens;
      },
      held(held, person, tool, target) {
        life?.askedYes(held, person);
        deps.show(turn, target ? `${tool} (${target})` : tool, unknown);
      },
      needsPerson: () => { life?.needsPerson(ids); },
      alone: () => { if (demand) deps.alone(demand); },
      closed: (id) => { const one = get(id); return !one || isClosed(one.status); },
    };
  }

  // However the answer came, and once it is on disk.
  mandates.onSettled(({ subject, demands, responsible, state }) => {
    if (subject.kind === "demand" && (state === "allowed" || state === "refused")) deps.life()?.authorized(demands ?? [subject.id], responsible);
  });

  return {
    automationOf,
    source,
    /** What a chain's saved first execution says once the turn itself is forgotten. */
    wokenWork(work: string): Wake | undefined {
      const demands = deps.life()?.demands, root = deps.rootOf(work);
      if (!demands || root === undefined || !demands.woke(root)) return undefined;
      const [first] = demands.demandsOfRun(root), automation = first && automationOf(first);
      return automation === undefined ? {} : { automation };
    },
    /** What waits for this person's yes, as `authorize` takes it. */
    asks: (demand: string, person: string): DemandAsk[] => asked(demand).flatMap(({ id, state, responsible, tool, target }) => (state === "waiting" && responsible === person ? [{ id, tool, ...(target ? { target } : {}) }] : [])),
    /** The person's answer to what this demand waits for; `ask`: to that action and no other. `by` is a person key from the server's own session, never a bot. */
    authorize(demand: string, by: string, answer: "yes" | "no", ask?: string): Authorized {
      const one = get(demand), pending = asked(demand).find(({ id, state }) => state === "waiting" && (ask === undefined || id === ask));
      if (!one || isClosed(one.status) || !pending) return { ok: false, refused: "not-waiting" };
      if (pending.responsible !== by || !deps.may({ ...one, person: by })) return { ok: false, refused: "not-yours" };
      return mandates.answer(pending.id, answer === "yes", by) ? { ok: true } : { ok: false, refused: "not-waiting" };
    },
    /** What was answered and the bot has not been told. */
    answers: (demand: string): Answered[] => asked(demand).flatMap(({ state, told, page, tool, target }) =>
      (told || page || (state !== "allowed" && state !== "refused") ? [] : [{ tool, ...(target ? { target } : {}), state }])),
    heard(demands: readonly string[]): void {
      for (const id of demands) for (const { id: pending, state, told } of asked(id)) if (!told && state !== "waiting") mandates.told(pending);
    },
  };
}

export type DemandAuthority = ReturnType<typeof createDemandAuthority>;
