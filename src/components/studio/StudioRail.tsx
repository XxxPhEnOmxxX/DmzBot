import { FolderTree, List, Map as MapIcon, Puzzle, Zap } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isSidebarToggle } from "@/lib/keyboard-shortcuts";
import { sidebarSectionAttention } from "@/lib/sidebar-attention";
import { useBotListOpen } from "@/lib/studio/bot-list-open";
import { useShowThreads } from "@/lib/thread-preferences";
import { useInboxSupport } from "@/state/inbox";
import { openThread } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useTeamPeople } from "@/state/team-people";
import { askArchivedBots } from "../bot-archive";
import { LiveCallPill } from "../LiveCallPill";
import { useAutomationsNeedYou } from "../SidebarFooterNav";
import { useInboxNews } from "../SidebarInboxRow";
import { SidebarProfileMenu } from "../SidebarProfileMenu";
import { SIMPLE_TOP_TOGGLE } from "../SidebarSimpleTop";
import { StorageNotice } from "../StorageNotice";

const RAIL_WIDTH = 56;

/** What waits in the bot list: something for the person to answer, and messages they have not read. */
function useBotListNews(): { waiting: boolean; unread: boolean } {
  const bots = useStoreSelector((state) => {
    const { waiting, unread } = sidebarSectionAttention(state.bots.filter((bot) => !bot.hidden), state.groups);
    return { waiting: waiting > 0, unread: unread > 0 };
  }, sameFields);
  const inbox = useInboxNews(), asked = useTeamPeople()?.needsYou, support = useInboxSupport();
  return { waiting: bots.waiting || inbox.pending || (support === "no" && Boolean(asked?.length)), unread: bots.unread || inbox.unread };
}

function RailButton({ id, label, icon, current = false, expanded, dot, tour, onClick, ref }: {
  id: string; label: string; icon: ReactNode; current?: boolean; expanded?: boolean; dot?: "danger" | "accent" | null; tour?: string; onClick: () => void; ref?: Ref<HTMLButtonElement>;
}) {
  return <button ref={ref} type="button" data-rail={id} data-tour={tour} aria-label={label} title={label} aria-current={current ? "page" : undefined} aria-expanded={expanded} onClick={onClick}
    className={cn(SIMPLE_TOP_TOGGLE, (current || expanded) && "bg-raised text-ink", current && "text-accent hover:text-accent")}>
    {icon}
    {dot && <span data-rail-dot={dot} aria-hidden="true" className={cn("absolute end-1 top-1 size-2 rounded-full ring-2 ring-panel", dot === "danger" ? "bg-danger" : "bg-accent")} />}
  </button>;
}

/** The column at the window's edge, on every page: the app's places, the bot list's button and the account. */
export function StudioRail() {
  const dispatch = useStoreDispatch(), store = useStoreRef(), showThreads = useShowThreads();
  const { activeView, pluginsOpen, hasTeam, selectedId, archived } = useStoreSelector((state) => ({
    activeView: state.activeView, pluginsOpen: state.pluginsOpen, hasTeam: Boolean(state.config?.team), selectedId: state.selectedId,
    archived: state.bots.filter((bot) => bot.hidden && !bot.movedTo).length,
  }), sameFields);
  const [open, setOpen] = useBotListOpen(), news = useBotListNews(), automationsNeedYou = useAutomationsNeedYou();
  const listButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isSidebarToggle(event)) return;
      event.preventDefault();
      setOpen(!open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);
  // Before the list is out of sight, so the focus never falls to the page.
  useLayoutEffect(() => {
    if (!open && document.activeElement?.closest("[data-sidebar]")) listButton.current?.focus();
  }, [open]);
  useLayoutEffect(() => {
    const page = document.documentElement.style;
    page.setProperty("--rail-beside", `${RAIL_WIDTH}px`);
    return () => { page.removeProperty("--rail-beside"); };
  }, []);

  const waiting = !open && news.waiting, unread = !open && news.unread;
  const listLabel = [t("studio.rail.list"), waiting && t("studio.rail.waiting"), unread && t("studio.rail.unread")].filter(Boolean).join(" · ");
  const automationsLabel = [t("sidebar.nav.automations"), automationsNeedYou && t("sidebar.account.automationsNeedYou")].filter(Boolean).join(" · ");
  return <div data-studio-rail style={{ width: RAIL_WIDTH }} className="relative z-20 flex h-full shrink-0 flex-col items-center gap-1 border-e-[0.5px] border-edge bg-panel pb-3 pt-3">
    <nav aria-label={t("studio.rail.label")} data-tour="tools" className="flex flex-col items-center gap-1">
      <RailButton id="studio" label={t("studio.rail.studio")} tour="team-tools" icon={<MapIcon size={18} />} current={activeView === "studio" || activeView === "chat"} onClick={() => dispatch({ type: "showStudio" })} />
      <RailButton ref={listButton} id="list" label={listLabel} icon={<List size={18} />} expanded={open} dot={waiting ? "danger" : unread ? "accent" : null} onClick={() => setOpen(!open)} />
      <RailButton id="automations" label={automationsLabel} tour="nav-automations" icon={<Zap size={18} />} current={activeView === "routines"} dot={automationsNeedYou ? "danger" : null} onClick={() => dispatch({ type: "showRoutines", view: "list" })} />
      {hasTeam && <RailButton id="files" label={t("sidebar.nav.teamFiles")} icon={<FolderTree size={18} />} current={activeView === "team-files"} onClick={() => dispatch({ type: "showTeamFiles" })} />}
      <RailButton id="apps" label={t("sidebar.nav.apps")} tour="nav-apps" icon={<Puzzle size={18} />} current={pluginsOpen} onClick={() => dispatch({ type: "togglePlugins", open: true })} />
    </nav>
    <div className="mt-auto flex flex-col items-center gap-2">
      <LiveCallPill iconOnly currentBotId={activeView === "chat" ? selectedId : null} onOpen={(botId, threadId) => openThread(dispatch, { botId, threadId }, store.state(), showThreads)} />
      <StorageNotice iconOnly />
      <SidebarProfileMenu archived={{ count: archived, open: askArchivedBots }} />
    </div>
  </div>;
}
