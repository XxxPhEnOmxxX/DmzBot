import type { OutboundPolicy } from "../shared/outbound.ts";
import { effectiveOutboundPolicy } from "../shared/outbound.ts";
import type { Notification } from "../shared/notification.ts";
import { HELD_NOTE } from "./auto-approve.ts";
import { appendDecision } from "./decision-log.ts";
import { conversationLanguage, serverLine } from "./server-lines.ts";
import { buildNotification } from "./notify.ts";
import type { OutboundRequestService } from "./outbound-requests.ts";
import { outboundCard, type CardCall } from "./outbound-requests.ts";
import type { BotRecord, GroupRecord, Store } from "./store.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
import { isScriptThread, SCRIPT_CANNOT_ASK } from "./routine-script-thread.ts";

/** How long a "Send on your behalf?" card waits on the person before it times out. */
export const OUTBOUND_HOLD_MS = 9 * 60_000;

/** The bot fields the hold reads. */
export type OutboundHoldBot = Pick<BotRecord, "id" | "name" | "color" | "outbound" | "avatarUrl" | "notifications">;

export interface OutboundHoldDeps {
  store: Pick<Store, "appendMessage" | "bot" | "messagesFor" | "patchMessage" | "roomActivities" | "setActivity" | "setTaskActivity" | "taskByThread">;
  dataDir: string;
  outboundRequests: OutboundRequestService;
  /** How long a "Send on your behalf?" card waits before it times out. */
  holdMs: number;
  connectorThread: (botId: string, threadId: string) => { group?: GroupRecord } | null;
  activeGroupTurnForBot: (botId: string, threadId?: string) => { threadId: string } | null;
  notify: (notification: Notification | null) => void;
}

export type OutboundHoldAnswer = { ok: true; approved: boolean } | { ok: false; text: string };

const CALLER_GONE = "DmzBot did not send this: the call stopped waiting for its answer.";

/** The rule a send goes out under without the card, or null when it waits on the card. At Full access a bot with no
 * sending rule of its own sends without asking; a stored rule is kept exactly as set. */
export function sendsWithoutAsking(rule: OutboundPolicy | undefined, fullAccess: boolean, opaque: boolean): "full-access" | "allow" | null {
  if (fullAccess && rule === undefined) return "full-access";
  // A call it cannot inspect (code run) goes out under "allow" only at Full access, as it would with no rule.
  return effectiveOutboundPolicy(rule, fullAccess).policy === "allow" && (!opaque || fullAccess) ? "allow" : null;
}

/** The conversation holds lasting changes (risk-gate.ts). A "send" still goes under a rule a person chose for the bot; a
 * "change" (writing, deleting, giving access) waits on the card whatever the rule. */
export type Held = "send" | "change";

function freed(bot: OutboundHoldBot, fullAccess: boolean, opaque: boolean, held: Held | undefined) {
  if (held === "change" || (held === "send" && bot.outbound === undefined)) return null;
  return sendsWithoutAsking(bot.outbound, fullAccess, opaque);
}

export interface OutboundHold {
  /** A send goes out without asking (Full access with no rule of its own, or "allow") or waits on the "Send on your behalf?" card. `fullAccess`: the turn runs at Full access. */
  hold(input: { bot: OutboundHoldBot; threadId: string; tool: string; calls: CardCall[]; opaque: boolean; fullAccess: boolean; active: () => boolean;
    /** Aborts when whoever asked stops waiting for the answer (server/caller-gone.ts). */
    gone?: AbortSignal; held?: Held }): Promise<OutboundHoldAnswer>;
  /** At dispatch time, against the bot as it is now: a send that needs no card is recorded; otherwise the hold must have been approved. Throws the refusal text. */
  beforeDispatch(input: { bot: OutboundHoldBot; threadId: string; tool: string; opaque: boolean; fullAccess: boolean; approved: boolean; gone?: AbortSignal; held?: Held }): void;
}

export function createOutboundHold(deps: OutboundHoldDeps): OutboundHold {
  const { store, outboundRequests, connectorThread, activeGroupTurnForBot, notify } = deps;
  const DATA_DIR = deps.dataDir;
  const { holdMs } = deps;

  return {
    async hold({ bot: currentSender, threadId, tool: outboundTool, calls: outboundCalls, opaque, fullAccess, active, gone, held: holds }) {
      const refuseOutbound = (text: string): OutboundHoldAnswer => ({ ok: false, text });
      if (gone?.aborted) return refuseOutbound(CALLER_GONE);
      if (!freed(currentSender, fullAccess, opaque, holds)) {
        // No one reads a script run's thread: a card there would wait on nobody.
        if (isScriptThread(threadId)) return refuseOutbound(SCRIPT_CANNOT_ASK);
        const { app, calls, summary, brief } = outboundCard(outboundCalls);
        const owner = connectorThread(currentSender.id, threadId);
        const held = outboundRequests.open({ botId: currentSender.id, threadId, tool: outboundTool, timeoutMs: holdMs });
        const card = store.appendMessage(threadId, {
          role: "bot",
          kind: "options",
          ...(owner?.group ? { from: { botId: currentSender.id, name: currentSender.name, color: currentSender.color } } : {}),
          card: {
            title: holds === "change" ? serverLine(conversationLanguage(threadId), "server.outsideContent.change.title") : "Send on your behalf?",
            subtitle: summary,
            options: ["Allow", "Deny"],
            requestId: held.requestId,
            tool: outboundTool,
            held: HELD_NOTE[holds ? "approval.held.outsideContent" : "approval.held.outbound"],
            heldCode: holds ? "approval.held.outsideContent" : "approval.held.outbound",
            outboundRequest: { tool: outboundTool, app, calls, ...(holds === "change" ? { change: true as const } : {}) },
          },
        });
        appendDecision(DATA_DIR, {
          threadId, requestId: held.requestId, botId: currentSender.id, botName: currentSender.name,
          tool: outboundTool, summary: brief, decision: "card-shown", source: "outbound",
        });
        if (owner?.group) {
          if (activeGroupTurnForBot(currentSender.id, threadId)?.threadId === threadId) store.setActivity(currentSender.id, "waiting-on-you", threadId);
        } else if (store.taskByThread(currentSender.id, threadId)?.busy) {
          store.setTaskActivity(currentSender.id, threadId, "waiting-on-you");
        }
        notify(buildNotification("approval", currentSender, threadId, brief, { avatarUrl: currentSender.avatarUrl }));
        const leave = () => outboundRequests.expire(held.requestId);
        gone?.addEventListener("abort", leave, { once: true });
        const answer = await held.answer;
        gone?.removeEventListener("abort", leave);
        outboundRequests.forget(held.requestId);
        if (active()) {
          if (owner?.group) {
            if (activeGroupTurnForBot(currentSender.id, threadId)?.threadId === threadId && turnWaitedOnPerson(store.roomActivities.of(currentSender.id, threadId))) store.setActivity(currentSender.id, "working", threadId);
          } else if (turnWaitedOnPerson(store.taskByThread(currentSender.id, threadId))) {
            store.setTaskActivity(currentSender.id, threadId, "working");
          }
        }
        if (answer !== "allow") {
          if (answer === "timeout") {
            const stale = store.messagesFor(threadId).find((message) => message.id === card.id);
            if (stale?.card && !stale.card.answered) {
              store.patchMessage(threadId, stale.id, { card: { ...stale.card, answered: "unavailable", dismissed: true } });
            }
          }
          return refuseOutbound(
            answer === "timeout"
              ? "DmzBot did not send this: nobody answered the approval in time. Ask the user before trying again."
              : "DmzBot did not send this: the user declined. Do not retry it; ask the user what they would like instead.",
          );
        }
        return { ok: true, approved: true };
      }
      return { ok: true, approved: false };
    },
    beforeDispatch({ bot: fresh, threadId, tool: outboundTool, opaque, fullAccess, approved, gone, held }) {
      if (gone?.aborted) throw new Error(CALLER_GONE);
      const rule = freed(fresh, fullAccess, opaque, held);
      if (rule) {
        appendDecision(DATA_DIR, { threadId, botId: fresh.id, botName: fresh.name, tool: outboundTool, decision: "auto-approved", source: "outbound", rule });
      } else if (!approved) {
        throw new Error("The outbound policy changed. Ask for approval again before sending.");
      }
    },
  };
}
