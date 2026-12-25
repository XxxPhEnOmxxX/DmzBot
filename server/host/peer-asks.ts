// An automation asking another agent through a link (ADR 0021 "Contrato para as portas", 2026-12-13-14 L8): what joins
// the door of reach (agent-links/reach.ts) to the mandate (mandate.ts) and to the hand-offs that were refused.
import type { AskedPeer } from "./mandate.ts";
import type { MandateAnswer, TurnRef } from "../../shared/mandate.ts";
import { namesTeammate, type RosterMember } from "../peer-roster.ts";

export interface PeerAsksDeps {
  mandates(): {
    askPeer(turn: TurnRef, to: AskedPeer): MandateAnswer;
    peerRefused(turn: TurnRef, to: AskedPeer, linked: boolean): void;
    peerAsked(turn: TurnRef, to: AskedPeer): void;
  };
  reach(): {
    peerOf(target: RosterMember): AskedPeer;
    hasLink(from: RosterMember, target: RosterMember, threadId: string): boolean;
    byLink(from: RosterMember, target: RosterMember, threadId: string): boolean;
  };
  bots(): readonly RosterMember[];
  generationOf(threadId: string): string | undefined;
}

export function createPeerAsks(deps: PeerAsksDeps) {
  /** The turn running in this conversation now; with none, nothing is allowed or recorded. */
  const turnOf = (botId: string, threadId: string): TurnRef | null => {
    const generation = deps.generationOf(threadId);
    return generation === undefined ? null : { botId, threadId, generation };
  };
  return {
    mayAsk(botId: string, threadId: string, to: AskedPeer): boolean {
      const turn = turnOf(botId, threadId);
      return turn !== null && deps.mandates().askPeer(turn, to).kind === "allow";
    },
    /** A hand-off to `target` was refused. */
    refused(threadId: string, from: RosterMember, target: RosterMember): void {
      const turn = turnOf(from.id, threadId);
      if (turn) deps.mandates().peerRefused(turn, deps.reach().peerOf(target), deps.reach().hasLink(from, target, threadId));
    },
    /** A hand-off went out: noted when a link carried it. `named` is what the call asked for. */
    sent(threadId: string, from: RosterMember, named: string): void {
      const turn = turnOf(from.id, threadId);
      const target = deps.bots().find((bot) => bot.id !== from.id && namesTeammate(bot, named));
      if (turn && target && deps.reach().byLink(from, target, threadId)) deps.mandates().peerAsked(turn, deps.reach().peerOf(target));
    },
  };
}

export type PeerAsks = ReturnType<typeof createPeerAsks>;
