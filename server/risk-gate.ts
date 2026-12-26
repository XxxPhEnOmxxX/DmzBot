// The door an attended turn's lasting actions go through once its conversation read outside content (ADR 0022): they wait
// for the person's yes, at any approval level. A turn nobody watches is the mandate's (ADR 0021), never a card's.
// Security invariant: what cannot be told is held.
import { actionTokens, connectorCallsIn, isOutboundTool, type ConnectorCall } from "../shared/outbound.ts";
import { classOf } from "./action-class.ts";

const MONEY = new Set(["CHARGE", "PAY", "PAYOUT", "TRANSFER", "REFUND", "BUY", "PURCHASE"]);
const HANDS_OVER = new Set(["SEND", "CREATE", "ADD", "NEW", "MAKE"]);
const SUMS = new Set(["PAYMENT", "PAYOUT", "REFUND", "MONEY"]);

/** By the call's name: a verb that moves money, or sending or creating a sum of it. */
export function movesMoney(name: string): boolean {
  const tokens = actionTokens(name);
  return tokens.some((token) => MONEY.has(token)) || (tokens.some((token) => HANDS_OVER.has(token)) && tokens.some((token) => SUMS.has(token)));
}

/** The connected-app calls of one request that wait on the card in a held conversation, and how: a "send" goes under the
 * bot's sending rule, a "change" waits whatever it says (outbound-hold.ts). Null when the request only reads. A call
 * that moves money is a change, and so is code nobody can read: it may do anything. */
export function sendingCalls(name: string, args: unknown, threadId: string): ConnectorCall[] {
  // By the name, and by the class: a change that invites someone sends to them whatever the tool is called.
  return connectorCallsIn(name, args).filter((call) => isOutboundTool(call.slug) || classOf({ tool: call.slug, server: "composio", args: call.arguments, threadId }) === "send-pay");
}

export function appCallsToHold<T extends { slug: string; arguments?: unknown }>(calls: readonly T[], threadId: string): { calls: T[]; held: "send" | "change" } | null {
  const found = calls.flatMap((call) => {
    const cls = classOf({ tool: call.slug, server: "composio", args: call.arguments, threadId });
    return cls === null ? [] : [{ call, send: cls === "send-pay" && call.slug !== "COMPOSIO_PROXY_EXECUTE" && !movesMoney(call.slug) }];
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
