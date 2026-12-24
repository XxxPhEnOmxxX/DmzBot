// ADR 0012, item 1.6: a turn asked for by a person without `bots.trust` asks before acting, whatever level the bot or the
// conversation is on. A turn no person asked for is left alone: what an automation may do is its mandate's (ADR 0021).
import type { ApprovalMode } from "../../shared/approval-mode.ts";
import type { Permission } from "../../shared/identity/permissions.ts";

export interface ApprovalFloorDeps {
  /** The turn running in a conversation now. */
  generationOf(threadId: string): string | undefined;
  /** Whose own request that turn is (host/turn-actor.ts). */
  askersOf(threadId: string, generation: string): readonly string[];
  /** The key of the person who owns the bot, or null for a bot nobody owns. */
  ownerOf(botId: string): string | null;
  /** The one person that turn acts for, or null (host/turn-actor.ts). */
  actorOf(threadId: string, generation: string): string | null;
  /** A person's effective permissions as identity.db has them now. */
  permissionsOf(key: string): ReadonlySet<Permission> | null;
}

export function createApprovalFloor(deps: ApprovalFloorDeps) {
  const trusted = (person: string) => deps.permissionsOf(person)?.has("bots.trust") === true;
  const lacking = (botId: string, askers: readonly string[]): boolean => {
    if (!askers.length) return false;
    const owner = deps.ownerOf(botId);
    return !askers.every(trusted) || (owner !== null && !trusted(owner));
  };
  /** Read again on every call, so a permission taken away counts from the next action. */
  function holds(botId: string, threadId: string): boolean {
    const generation = deps.generationOf(threadId);
    return lacking(botId, generation ? deps.askersOf(threadId, generation) : []);
  }
  return {
    holds,
    /** Whether `person` may not answer a card while this conversation's turn runs: someone else's turn that acts without
     * asking, where their words or their yes would act with no card of their own. `level`: the running turn's. */
    refusesAnswer(threadId: string, person: string, mayActAlone: boolean, level: () => ApprovalMode): boolean {
      const generation = mayActAlone ? undefined : deps.generationOf(threadId);
      return generation !== undefined && deps.actorOf(threadId, generation) !== person && level() !== "ask";
    },
    /** A level worked out before the turn's asker was recorded, as that turn runs it. */
    cap: (botId: string, threadId: string, level: ApprovalMode): ApprovalMode => (holds(botId, threadId) ? "ask" : level),
    /** The level of a conversation that is `person`'s own before their turn begins: what an engine started ahead runs at. */
    capFor: (botId: string, person: string | null, level: ApprovalMode): ApprovalMode => (lacking(botId, person ? [person] : []) ? "ask" : level),
  };
}
