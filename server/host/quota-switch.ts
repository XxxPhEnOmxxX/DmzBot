import type { ResolvedSender } from "../../shared/wire.ts";
import type { InstanceConfigMap } from "../contracts.ts";
import type { DataContext } from "../data-context.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import { createQuotaSwitch, type QuotaRequest, type QuotaSwitchDeps } from "../quota-switch.ts";
import type { BotRecord, Message } from "../store.ts";
import { queuedTurnTrigger, type UsageTrigger } from "../usage-ledger.ts";

export interface QuotaSwitchHostDeps extends Pick<QuotaSwitchDeps, "store" | "coordinator" | "turnStops" | "takeover" | "signedOutNotice"> {
  registry: Pick<ProviderRegistry, "instances" | "access">;
  providerConfigs(): InstanceConfigMap;
  policyModelRefusal(instance: { instanceId: string; driverKind: string }): string | undefined;
  checkedTaskModelSwitch(
    current: BotRecord, raw: unknown, updateBotDefault: boolean, resetApprovalToAsk: boolean, requireAvailableModel?: boolean,
  ): ReturnType<QuotaSwitchDeps["gate"]>;
  threadBusy(botId: string, threadId: string): boolean;
  directRequestOwners: { get(threadId: string): QuotaRequest | undefined };
  /** Other cards the harness raises and settles itself: true when it was one. */
  ownCards?(requestId: string, behavior: "allow" | "deny" | "answer"): boolean;
  startOrQueueDirectMessage(
    botId: string, threadId: string, text: string, replyTo?: Message, sendId?: string, sender?: ResolvedSender,
    trigger?: UsageTrigger, via?: "call", callId?: string, dataContext?: DataContext,
  ): Promise<unknown>;
}

export function createQuotaSwitchHost(deps: QuotaSwitchHostDeps) {
  const {
    store, coordinator, registry, turnStops, providerConfigs, policyModelRefusal,
    checkedTaskModelSwitch, threadBusy, directRequestOwners, startOrQueueDirectMessage, takeover,
  } = deps;

  /** Who each person's message was spent for, until it is resent: the thread's current trigger may be someone else's by then. */
  const triggers = new Map<string, UsageTrigger>();
  const noteTrigger = (messageId: string, trigger: UsageTrigger) => {
    triggers.delete(messageId);
    triggers.set(messageId, trigger);
    if (triggers.size > 500) triggers.delete(triggers.keys().next().value!);
  };

  const quotaSwitch = createQuotaSwitch({
    store, coordinator, registry, turnStops, takeover,
    access: instanceId => providerConfigs()[instanceId]?.access ?? registry.access(instanceId),
    refusal: policyModelRefusal,
    gate: (thread, selection) => checkedTaskModelSwitch(thread, selection, false, false, true),
    busy: threadBusy,
    request: threadId => directRequestOwners.get(threadId),
    resend: (botId, threadId, message, replyTo, spoken) => startOrQueueDirectMessage(botId, threadId, message.text ?? "", replyTo, undefined, message.sender, queuedTurnTrigger({ trigger: triggers.get(message.id), sender: message.sender, peerAsk: message.peerAsk }), spoken.via, spoken.callId, message.dataContext),
    signedOutNotice: deps.signedOutNotice,
  });

  /** Settles a card the harness raised itself (one of `ownCards` or a quota-switch offer); undefined for any other card. */
  async function harnessCardOutcome(threadId: string, requestId: string, behavior: "allow" | "deny" | "answer", message: unknown): Promise<string | undefined> {
    if (!store.messagesFor(threadId).some(candidate => candidate.card?.requestId === requestId)) return undefined;
    if (deps.ownCards?.(requestId, behavior)) return behavior === "allow" ? "allowed-once" : "rejected";
    return await quotaSwitch.answer(threadId, requestId, behavior, message) ?? undefined;
  }

  return { quotaSwitch, harnessCardOutcome, noteTrigger };
}
