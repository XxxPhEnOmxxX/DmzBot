// Where a turn comes from, for what a bot would start on a channel (spec 2026-12-27-97, section 2): the order of a person,
// an automation, or what the bot itself owes. Security invariant: read from the server's own record of the turn
// (turn-actor.ts), never from a request or a model; a turn it cannot place starts nothing.
import type { TurnRef, WorkSubject } from "../../shared/mandate.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import type { createTurnActors } from "./turn-actor.ts";

export interface StartOriginDeps {
  turns: Pick<ReturnType<typeof createTurnActors>, "automationOf" | "byAutomation" | "throughMessenger" | "turnActorOf" | "woken" | "beganBy">;
  /** What kind of automation has this id now (host/automation-authority.ts). */
  kindOf(id: string): WorkSubject["kind"] | undefined;
  /** What the bot owes in a turn the server woke it for (demands/authority.ts). */
  demandOf(turn: TurnRef): string | undefined;
  /** The conversation answers another agent, through a link between them. */
  linked(threadId: string): boolean;
  /** The conversation is a group of a messenger. */
  inGroup(threadId: string): boolean;
}

const AUTOMATIONS: ReadonlySet<WorkSubject["kind"]> = new Set(["routine", "webhook", "app", "channel", "messenger-trigger"]);

export function createStartOrigin({ turns, kindOf, demandOf, linked, inGroup }: StartOriginDeps) {
  return function originOf(turn: TurnRef): StartOrigin | null {
    const { threadId, generation } = turn;
    if (linked(threadId) || inGroup(threadId)) return null;
    const person = turns.turnActorOf(threadId, generation);

    let automation: string | undefined;
    if (turns.byAutomation(threadId, generation)) {
      const id = turns.automationOf(threadId, generation), kind = id === undefined ? undefined : kindOf(id);
      if (kind !== undefined && AUTOMATIONS.has(kind)) automation = id;
      // The link of an outside contact is one of these too, and in it only what the bot owes them starts anything.
      else if (kind !== "messenger") return null;
      // Its words wait for the yes of its author on the web.
      if (automation !== undefined && turns.throughMessenger(threadId, generation)) return null;
    }

    if (turns.woken(threadId, generation)) {
      const demand = demandOf(turn);
      return demand === undefined ? null : { way: "own", demand, ...(person === null ? {} : { person }), ...(automation === undefined ? {} : { automation }) };
    }
    if (turns.byAutomation(threadId, generation)) return automation === undefined || person === null ? null : { way: "automation", person, automation };
    return person === null ? null : { way: "order", person, ...(turns.beganBy(threadId, generation) === "passed" ? { passed: true as const } : {}) };
  };
}

/** The same, of the turn that ends in a person's own conversation: what the server woke it for, or null. */
export function wokenOrigin(turns: Pick<ReturnType<typeof createTurnActors>, "latestTurn">, demandsOf: (threadId: string) => readonly string[], threadId: string): Extract<StartOrigin, { way: "own" }> | null {
  const turn = turns.latestTurn(threadId), demand = turn?.woken ? demandsOf(threadId)[0] : undefined;
  return demand === undefined ? null : { way: "own", demand, ...(turn!.person === null ? {} : { person: turn!.person }), ...(turn!.automation === undefined ? {} : { automation: turn!.automation }) };
}
