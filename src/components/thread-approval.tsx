import { useState, type ComponentProps, type ReactNode } from "react";

import { useServerGrants } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { approvalModeFor, type ApprovalMode } from "../../shared/approval-mode";
import type { ApprovalModeSelector } from "./ApprovalModeSelector";
import { CommandAllowlistDialog } from "./lazy-screens";

export type ApprovalChoice = ComponentProps<typeof ApprovalModeSelector>;

/** One conversation's approval level as every control offers it (the composer and the bot panel), with the dialogs a
 * choice can open: the command allowlist. */
export function useThreadApproval(bot: Bot | undefined): { choice: ApprovalChoice | undefined; dialogs: ReactNode } {
  const dispatch = useStoreDispatch(), instances = useStoreSelector((state) => state.instances);
  const [allowlist, setAllowlist] = useState<{ botId: string; botName: string; threadId: string } | null>(null);
  const engine = bot ? instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId) : undefined;
  const trusted = useServerGrants("bots.trust");
  const onSelect = (mode: ApprovalMode) => {
    if (!bot || mode === approvalModeFor(bot)) return;
    if (mode === "custom" && !trusted) return;
    dispatch({ type: "updateTask", botId: bot.id, threadId: bot.threadId, patch: { approvalMode: mode } });
  };
  const choice: ApprovalChoice | undefined = bot && engine ? {
    approvalMode: bot.approvalMode,
    autoApprove: bot.autoApprove,
    providerName: engine.displayName,
    driverKind: engine.driverKind,
    onSelect,
    busy: Boolean(bot.busy),
    trustedModesAvailable: trusted,
    onManageCommandAllowlist: trusted ? () => setAllowlist({ botId: bot.id, botName: bot.name, threadId: bot.threadId }) : undefined,
  } : undefined;
  const dialogs = (
    <>
      {allowlist && <CommandAllowlistDialog key={`${allowlist.botId}:${allowlist.threadId}`} {...allowlist} onClose={() => setAllowlist(null)} />}
    </>
  );
  return { choice, dialogs };
}
