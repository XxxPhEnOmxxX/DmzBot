// The door an attended turn's lasting actions go through once its conversation read outside content (ADR 0022): they wait
// for the person's yes, at any approval level. A turn nobody watches is the mandate's (ADR 0021), never a card's.
// Security invariant: what cannot be told is held.
export interface RiskGateDeps {
  /** server/turn-taint.ts `turnReadOutside`. */
  readOutside(threadId: string): boolean;
  /** The turn running in a conversation now. */
  generationOf(threadId: string): string | undefined;
  /** Whether the mandate is what decides this turn (host/mandate.ts `unattended`). */
  unattended(turn: { botId: string; threadId: string; generation: string }): boolean;
}

export function createRiskGate(deps: RiskGateDeps) {
  return {
    holds(botId: string, threadId: string): boolean {
      try {
        if (!deps.readOutside(threadId)) return false;
        const generation = deps.generationOf(threadId);
        return generation === undefined || !deps.unattended({ botId, threadId, generation });
      } catch {
        return true;
      }
    },
  };
}
