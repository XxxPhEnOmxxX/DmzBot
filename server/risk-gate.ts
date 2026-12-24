// The door an attended turn's lasting actions go through once its conversation read outside content (ADR 0022): they wait
// for the person's yes, at any approval level. A turn nobody watches is the mandate's (ADR 0021), never a card's.
// Security invariant: what cannot be told is held.
import { classOf } from "./action-class.ts";

/** The connected-app calls of one request that wait on the card in a held conversation, and how: a "send" goes under the
 * bot's sending rule, a "change" waits whatever it says (outbound-hold.ts). Null when the request only reads. Code
 * nobody can read is a change: it may do anything. */
export function appCallsToHold<T extends { slug: string; arguments?: unknown }>(calls: readonly T[], threadId: string): { calls: T[]; held: "send" | "change" } | null {
  const found = calls.flatMap((call) => {
    const cls = classOf({ tool: call.slug, server: "composio", args: call.arguments, threadId });
    return cls === null ? [] : [{ call, send: cls === "send-pay" && call.slug !== "COMPOSIO_PROXY_EXECUTE" }];
  });
  if (!found.length) return null;
  return { calls: found.map((one) => one.call), held: found.every((one) => one.send) ? "send" : "change" };
}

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
