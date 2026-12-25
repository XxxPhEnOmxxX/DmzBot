// The groups on the sidebar: those holding a bot this person sees, and the groups above them. With none, nothing is drawn
// and nothing is asked. The lists above it are unchanged.
import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { openBot } from "@/state/store";
import { readsChats } from "@/lib/can-chat";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { orgTree } from "@/lib/org-tree";
import { useShowThreads } from "@/lib/thread-preferences";
import { useOrgView } from "@/lib/use-org-view";
import { openBotSettings } from "./bot-panel/panel-link";
import { GroupTree } from "./GroupTree";

/** What choosing a bot in the tree does: its chat, or its settings for who only manages it. */
export function useOpenTreeBot() {
  const dispatch = useStoreDispatch();
  const bots = useStoreSelector((state) => state.bots);
  const showThreads = useShowThreads();
  return (botId: string) => {
    const bot = bots.find((one) => one.id === botId);
    if (!bot) return;
    if (!readsChats(bot)) openBotSettings(dispatch, "identity", { botId });
    else openBot(dispatch, bot, showThreads);
  };
}

export function SidebarGroups({ onOpened }: { onOpened?: () => void }) {
  const bots = useStoreSelector((state) => state.bots);
  const openTreeBot = useOpenTreeBot();
  const view = useOrgView(bots.some((bot) => bot.unitId && !bot.hidden));
  const [shut, setShut] = useState(false);
  const nodes = view ? orgTree(view.units, bots, { onlyWithBots: true }) : [];
  if (!nodes.length) return null;
  const open = (botId: string) => { openTreeBot(botId); onOpened?.(); };
  return (
    <div className="flex flex-col gap-0.5 pt-3" data-sidebar-groups>
      <button type="button" aria-expanded={!shut} onClick={() => setShut(!shut)}
        className="flex min-h-11 items-center gap-1 px-3 text-[12px] font-medium text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-focus sm:min-h-7">
        {t("settings.page.groups")}
        <ChevronDown size={12} aria-hidden="true" className={cn("transition-transform", shut && "-rotate-90")} />
      </button>
      {!shut && <GroupTree nodes={nodes} label={t("settings.page.groups")} onOpen={open} />}
    </div>
  );
}
