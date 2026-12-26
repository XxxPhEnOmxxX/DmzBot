// An automation asking another agent through a link (ADR 0021 "Contrato para as portas", 2026-12-13-14 L8): what joins
// the door of reach (agent-links/reach.ts) to the mandate (mandate.ts) and to the hand-offs that were refused.
import type { AskedPeer } from "./mandate.ts";
import type { MandateAnswer, TurnRef } from "../../shared/mandate.ts";
import { canReach, namesTeammate, type RosterMember } from "../peer-roster.ts";

export interface PeerAsksDeps {
  mandates(): {
    askPeer(turn: TurnRef, to: AskedPeer): MandateAnswer;
    peerRefused(turn: TurnRef, to: AskedPeer, linked: boolean): void;
    peerAsked(turn: TurnRef, to: AskedPeer): void;
  };
  reach(): {
    linkTo(from: RosterMember, target: RosterMember, threadId: string): { id: string } | null;
    byLink(from: RosterMember, target: RosterMember, threadId: string): boolean;
    linkable(from: RosterMember, bots: readonly RosterMember[]): readonly RosterMember[];
  };
  bots(): readonly RosterMember[];
  generationOf(threadId: string): string | undefined;
  /** An agent from outside asks from its own conversation with no turn of ours (external-runtime-gate.ts). */
  agentOnThread(threadId: string): string | undefined;
  /** The generation its requests carry. */
  outsideGeneration: string;
}

export function createPeerAsks(deps: PeerAsksDeps) {
  /** The turn running in this conversation now; with none, nothing is allowed or recorded. */
  const turnOf = (botId: string, threadId: string): TurnRef | null => {
    const generation = deps.agentOnThread(threadId) === undefined ? deps.generationOf(threadId) : deps.outsideGeneration;
    return generation === undefined ? null : { botId, threadId, generation };
  };
  return {
    /** The agents these bots have a link to: what their automation's mandate may name. */
    peersOf(botIds: readonly string[]): { id: string; name: string }[] {
      const from = deps.bots().filter((bot) => botIds.includes(bot.id));
      const found = new Map(from.flatMap((one) => deps.reach().linkable(one, deps.bots())).map((bot) => [bot.id, bot.name]));
      return [...found].map(([id, name]) => ({ id, name }));
    },
    mayAsk(botId: string, threadId: string, to: AskedPeer): boolean {
      const turn = turnOf(botId, threadId);
      return turn !== null && deps.mandates().askPeer(turn, to).kind === "allow";
    },
    /** A bot `from` is never told about, that only a link of its would reach: the roster names none of those, and a
     * refused request for it is still the automation's to record. Null when the link and the mandate already let it by. */
    onlyByLink(threadId: string, from: RosterMember, raw: string): RosterMember | null {
      return deps.bots().find((bot) => bot.id !== from.id && namesTeammate(bot, raw) && !canReach(from, bot)
        && deps.reach().linkTo(from, bot, threadId) !== null && !deps.reach().byLink(from, bot, threadId)) ?? null;
    },
    /** A hand-off to `target` was refused. */
    refused(threadId: string, from: RosterMember, target: RosterMember): void {
      const turn = turnOf(from.id, threadId);
      if (!turn) return;
      const link = deps.reach().linkTo(from, target, threadId);
      deps.mandates().peerRefused(turn, { id: target.id, name: target.name, ...(link ? { link: link.id } : {}) }, link !== null);
    },
    /** A hand-off went out: noted when a link carried it. `named` is what the call asked for. */
    sent(threadId: string, from: RosterMember, named: string): void {
      const turn = turnOf(from.id, threadId);
      const target = deps.bots().find((bot) => bot.id !== from.id && namesTeammate(bot, named));
      if (turn && target && deps.reach().byLink(from, target, threadId)) deps.mandates().peerAsked(turn, target);
    },
  };
}

export type PeerAsks = ReturnType<typeof createPeerAsks>;
