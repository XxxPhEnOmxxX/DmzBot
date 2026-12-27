// The decision and extraction models' calls as usage ledger rows: the helper model's, apart from conversation turns,
// on the bot and conversation the call was made for.
import { randomUUID } from "node:crypto";

import type { HelperCall, HelperOwner, OnHelperUsage } from "./decider/types.ts";
import type { UsageRow } from "./usage-ledger.ts";

/** The name of a row no bot asked for, such as Settings' key test. */
const NO_BOT_NAME = "Helper model";

export interface HelperUsageDeps {
  botName(botId: string): string | undefined;
  /** The person whose turn the conversation is on. */
  person?(threadId: string): string | undefined;
  book(row: Omit<UsageRow, "at" | "costSource">, tokensReported: boolean): void;
}

export function createHelperUsage(deps: HelperUsageDeps): OnHelperUsage {
  return (call: HelperCall, owner: HelperOwner) => {
    const botId = owner.botId ?? "";
    const email = "email" in owner ? owner.email : owner.threadId ? deps.person?.(owner.threadId) : undefined;
    deps.book({
      botId,
      botName: botId ? deps.botName(botId) ?? botId : NO_BOT_NAME,
      // Unique when there is no conversation: the row's key is its time, thread and bot.
      threadId: owner.threadId ?? `helper-${call.seam}-${randomUUID()}`,
      instanceId: `helper:${call.provider}`,
      driverKind: call.provider,
      model: call.model ?? call.provider,
      input: call.inputTokens ?? 0,
      output: call.outputTokens ?? 0,
      costUsd: null,
      trigger: { kind: "helper", ...(botId ? { botId } : {}), job: call.seam, ...(email ? { email } : {}) },
    }, call.inputTokens !== undefined);
  };
}
