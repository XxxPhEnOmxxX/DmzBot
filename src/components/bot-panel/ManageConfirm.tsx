// The yes asked before a bot is archived or deleted.
import { botConfirmProps, useTablesGo } from "../ArchivedBotsPanel";
import { ConfirmDialog } from "../ConfirmDialog";
import type { Bot } from "@/state/store";
import type { useBotActions } from "./bot-actions";

type BotActions = ReturnType<typeof useBotActions>;

export function ManageConfirm({ bot, kind, actions }: { bot: Bot; kind: NonNullable<BotActions["confirm"]>; actions: BotActions }) {
  const tables = useTablesGo();
  return (
    <ConfirmDialog
      {...botConfirmProps({ kind, bot }, { archive: actions.confirmed, remove: actions.confirmed }, tables)}
      onCancel={actions.cancelConfirm}
    />
  );
}
