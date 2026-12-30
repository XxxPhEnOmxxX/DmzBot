import { useState } from "react";
import { Archive, CheckCheck, Copy, CopyPlus, EyeOff, MessageSquare, MoreHorizontal, Pin, Trash2 } from "lucide-react";
import { BOT_PROFILE_LIMITS } from "../../../../shared/bot-profile";
import { t } from "@/lib/i18n";
import { mascotOf, type BotState } from "@/lib/studio/bot-state";
import { useCanCustomizeNewBot } from "@/lib/use-permission";
import { useShowThreads } from "@/lib/thread-preferences";
import { openBot } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { offersOwnDelete, useTeamPeople } from "@/state/team-people";
import { BotAvatar } from "../../Avatar";
import { AvatarEditorCard } from "../../bot-panel/AvatarEditorCard";
import { useBotActions } from "../../bot-panel/bot-actions";
import { ManageConfirm } from "../../bot-panel/ManageConfirm";
import { showDefaultBot } from "../../DefaultBotControls";
import { SidebarPopoverMenu, type SidebarMenuItem } from "../../SidebarPopoverMenu";
import { BotStateMark } from "../BotStateMark";
import { NodeModal } from "../open/NodeModal";
import { TextRow } from "./CardRow";
import { useCard } from "./card-hold";

export function CardTop({ state }: { state: BotState }) {
  const { bot, who, save, below } = useCard(), dispatch = useStoreDispatch(), threads = useShowThreads(), [drawing, setDrawing] = useState(false);
  const face = <BotAvatar {...mascotOf(bot, state)} label="" size={56} surface="full" />;
  return <div className="pb-1">
    <div className="flex flex-wrap items-center gap-3 px-3 pb-1 pt-3">
      <div data-card-row="avatar" className="shrink-0">{who.uses ? <button type="button" onClick={() => setDrawing(true)} aria-label={t("botPanel.avatar.edit")} title={t("botPanel.avatar.edit")} className="shrink-0 rounded-[16px] hover:opacity-80">{face}</button> : <span className="shrink-0">{face}</span>}</div>
      <div className="min-w-0 flex-1"><BotStateMark state={state} word className="text-[13px]" />{below("avatar")}</div>
      {who.talks && <button type="button" onClick={() => openBot(dispatch, bot, threads)} className="ui-button ui-button-sm shrink-0 gap-1.5"><MessageSquare size={14} aria-hidden />{t("studio.card.talk")}</button>}
      <CardMenu />
      {drawing && <NodeModal onClose={() => setDrawing(false)} steps={[{ title: t("botPanel.avatar.edit"), body: <><AvatarEditorCard bot={bot} inModal generates={who.setsUp} onClose={() => setDrawing(false)}
        onPatch={(patch) => void save(patch, { at: "avatar", said: t("common.saved"), absent: { avatarCrop: "mascot", avatarZoom: 1, avatarFocusX: 0.5, avatarFocusY: 0.5 } })} />{below("avatar")}</> }]} />}
    </div>
    <TextRow id="name" label={t("botSettings.identity.name")} value={bot.name} limit={BOT_PROFILE_LIMITS.name} required />
    <TextRow id="title" label={t("botSettings.identity.title")} value={bot.title} limit={BOT_PROFILE_LIMITS.title} />
  </div>;
}

/** What is done to the bot as a whole, under the rules its settings page has today. */
function CardMenu() {
  const { bot, who } = useCard(), dispatch = useStoreDispatch(), actions = useBotActions(bot), team = useTeamPeople(), copies = useCanCustomizeNewBot();
  const mine = Boolean(bot.defaultBot) && who.setsUp, archives = !bot.defaultBot && who.manages;
  const items: SidebarMenuItem[] = [
    ...(who.uses ? [{ key: "pin", label: t(bot.pinned ? "sidebar.bot.unpin" : "sidebar.bot.pin"), icon: <Pin size={16} aria-hidden />, onSelect: actions.togglePin }] : []),
    ...(copies && who.edits && !bot.defaultBot ? [{ key: "duplicate", label: t("sidebar.bot.duplicate"), icon: <CopyPlus size={16} aria-hidden />, onSelect: actions.duplicate }] : []),
    { key: "copy-id", label: t("sidebar.copyConversationId"), icon: <Copy size={16} aria-hidden />, onSelect: () => void actions.copyId() },
    ...(who.talks && actions.hasUnread ? [{ key: "read", label: t("sidebar.bot.markAllRead"), icon: <CheckCheck size={16} aria-hidden />, disabled: actions.reading, onSelect: actions.markAllRead }] : []),
    ...(mine ? [{ key: "hide", label: t("defaultBot.hide"), icon: <EyeOff size={16} aria-hidden />, onSelect: () => showDefaultBot(dispatch, bot, false) }] : []),
    ...(archives ? [{ key: "archive", label: t("sidebar.bot.archive"), note: actions.archiveHint, icon: <Archive size={16} aria-hidden />, disabled: actions.archiveBlocked, separatorBefore: true, onSelect: actions.requestArchive }] : []),
    ...(archives || offersOwnDelete(bot, team) ? [{ key: "delete", label: t("common.delete"), icon: <Trash2 size={16} aria-hidden />, disabled: actions.deleting, onSelect: actions.requestDelete }] : []),
  ];
  return <>
    <SidebarPopoverMenu items={items} ariaLabel={t("studio.actionsOf", { name: bot.name })} align="end" triggerClassName="rounded-md" triggerTitle={t("chat.more")}
      renderTrigger={() => <span className="flex size-8 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><MoreHorizontal size={16} aria-hidden /></span>} />
    {actions.readError && <span role="alert" className="text-[12px] text-danger">{actions.readError}</span>}
    {actions.confirm && <ManageConfirm bot={bot} kind={actions.confirm} actions={actions} />}
  </>;
}
