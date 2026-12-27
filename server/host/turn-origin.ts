// Where a turn's work began, from the harness's own records, never from model text: what it hands on keeps it.
import type { HandoffView } from "../coordinator.ts";
import { OUTSIDE, type WorkOrigin } from "../peer-provenance.ts";

export interface TurnOriginDeps {
  node(id: string): Pick<HandoffView, "rootId" | "origin"> | null | undefined;
  /** The conversation's latest request (index.ts directRequestOwners). */
  request(threadId: string): { origin?: WorkOrigin; stopped?: boolean; generations: ReadonlySet<string> } | undefined;
  /** Whether words from a messenger are in the turn (turn-actor.ts). */
  throughMessenger(threadId: string, generation: string): boolean;
}
export interface OriginTurn { threadId: string; generation: string; roomHandoffId?: string; externalRuntime?: unknown }

export function createTurnOrigin(deps: TurnOriginDeps) {
  const began = ({ threadId, generation, roomHandoffId, externalRuntime }: OriginTurn): WorkOrigin => {
    if (externalRuntime) return OUTSIDE;
    if (roomHandoffId) {
      const node = deps.node(roomHandoffId);
      return (node && deps.node(node.rootId)?.origin) ?? OUTSIDE;
    }
    const request = deps.request(threadId);
    return !request?.origin || request.stopped || !request.generations.has(generation) ? OUTSIDE : request.origin;
  };
  return (turn: OriginTurn): WorkOrigin => {
    const origin = began(turn);
    return !origin.messenger && deps.throughMessenger(turn.threadId, turn.generation) ? { ...origin, messenger: true } : origin;
  };
}
