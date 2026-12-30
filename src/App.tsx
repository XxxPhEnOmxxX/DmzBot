import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronLeft, Loader2, Menu } from "lucide-react";
import { openBot, StoreProvider } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { nextShortcutBot, shortcutBots, shownBotIds } from "@/lib/sidebar-shortcut-order";
import { useShowThreads } from "@/lib/thread-preferences";
import { useWelcomeViewer } from "@/components/onboarding/welcome-viewer";
import {
  LazyAppNotices, LazyFirstConversationTour, LazyGuidedTour,
  LazyDmzBotWelcome, LazyPublishTemplateHost, LazyWelcomeGate,
} from "@/components/lazy-overlays";
import { NewBotNameHost } from "@/components/NewBotName";
import { NewBotLimitsHost } from "@/components/NewBotLimits";
import { noEnginesDue, spotlightsQuiet, type WelcomeViewer } from "@/lib/onboarding";
import { LiveCallHost } from "@/components/LiveCallHost";
import { ThreadRefsProvider } from "@/components/ThreadRefs";
import { initAnalytics } from "@/lib/analytics";
import { serverPrivacyArrived } from "@/lib/usage-data";
import { useAppLoadSignal } from "@/lib/app-load";
import { Sidebar } from "@/components/Sidebar";
import { ChatView } from "@/components/ChatView";
import { HandoffExchangeHost } from "@/components/HandoffExchange";
import { StudioRail } from "@/components/studio/StudioRail";
import { StudioShell } from "@/components/studio/StudioShell";
import { useRoomFeed } from "@/components/room-feed/use-room-feed";
import { useFeedThreadFull } from "@/components/room-feed/feed-fit";
import { PHONE_LAYOUT, SIDEBAR_AND_NARROW_PANEL_FIT, SIDEBAR_AND_PANEL_FIT, SIDEBAR_INLINE, TWO_SIDE_PANELS_FIT, useMediaQuery } from "@/lib/use-media-query";
import { anySidePanel, panelsMovingSidebar, sidebarFoldsForPanel, type OpenSidePanels } from "@/lib/sidebar-fold";
import { preloadConnectedApps } from "@/lib/connected-apps";
import {
  ActivityPanel, AnnouncementsPage, ComputerPanel, InboxPanel, InspectorPanel, KeyboardShortcutsModal,
  PluginsPanel, preloadScreens, PublishedAppsPage, SkillBurgersPage, RoomDataPanel, RoomPanel, SettingsModal, TeamFilesPage, TriggersPage,
} from "@/components/lazy-screens";
import {
  ForkPanel, GroupView, NoEngines, RoomFeedView, WebPanelPage,
} from "@/components/lazy-views";
import { useAdvancedMode } from "@/lib/interface-mode";
import { closeRoomPanel, useRoomData, useRoomPanelShown } from "@/lib/room-panel";
import { closeAppPreview, useAppPreview } from "@/lib/app-preview";
import { closeFilePreview, previewHoldsChatSide, useFilePreview } from "@/lib/file-preview";
import { NotificationRail, NotificationsPanel } from "@/components/NotificationsPanel";
import { useNotificationFeed } from "@/lib/notification-preferences";
import { AppGrantNotice } from "@/components/AppGrantPrompt";
import { LiveConnectionStrip } from "@/components/LiveConnectionStrip";
import { useTeamChats } from "@/state/team-chats";
import { needsYouVersion, useTeamPeopleLoader } from "@/state/team-people";
import { newChatBot } from "@/state/new-chat";
import { useTeamPresence } from "@/state/team-presence";
import { closeInbox, inboxVersion, useInboxLoader, useInboxPanel, useInboxReady } from "@/state/inbox";
import { CommandPalette } from "@/components/CommandPalette";
import { t } from "@/lib/i18n";
import { botCycleStep, isFocusComposerShortcut, shouldOpenKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import { isStartFreshShortcut, startFreshRefusal } from "@/lib/start-fresh";
import { useThreadCycleKeys } from "@/components/thread-cycle";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { botUnreadCount, showBrowserUnread } from "@/lib/bot-unread";
import { useConnectLink } from "@/lib/use-connect-link";
import { useBotListDrawer } from "@/hooks/use-bot-list-drawer";
import { useSwitchHold } from "@/hooks/use-switch-hold";
import { usePrefetchedSwitch, useReadAhead } from "@/state/use-thread-prefetch";
import { usePhoneBack } from "@/hooks/use-phone-back";
import { useRememberedSidePanel } from "@/hooks/use-remembered-side-panel";
import { closeSidePanels } from "@/lib/page-open";
import { phoneBackStep, phoneBackSteps, stepsHome } from "@/lib/phone-back";
import { phoneLayerBack, phoneLayerCount, subscribePhoneLayers } from "@/lib/phone-layers";
import { homeFor } from "@/lib/studio/home";
import { useViewerEmail } from "@/lib/default-bot";
import { useBotListOpen } from "@/lib/studio/bot-list-open";
import { useExternalChatLinks } from "@/hooks/use-external-chat-links"; import { isPlaceId } from "../shared/place-ids";
import { useUsageSnapshot } from "@/hooks/use-usage-snapshot";
import { useReadShownChatOnFocus } from "@/hooks/use-read-shown-chat";
import { usePresence } from "@/hooks/use-presence"; import { useFeature } from "@/lib/use-feature";
import { ChatNotice, ShellErrorBanner } from "@/components/ChatErrorBanner";
import { loadingLine } from "@/lib/app-loading";
import { useServerGrants } from "@/lib/use-permission";
import { useAiSwitchKeeper } from "@/lib/ai-switch";
import { useSessionEnded } from "@/lib/session-ended";
import { AppPreviewPanel } from "@/components/published-apps/AppPreviewPanel";
import { FilePreviewPanel } from "@/components/FilePreviewPanel";
import { refreshPublishedApps } from "@/lib/own-published-apps";
import { api } from "@/state/api";
import { canChat } from "@/lib/can-chat";

function Shell({ viewer }: { viewer: WelcomeViewer | null }) {
  const store = useStoreRef();
  const dispatch = store.dispatch;
  const {
    config, bots, groups, notifications, forkPanel, hydrated, connected,
    activeView, behind, selectedId, newChat, pluginsOpen, settingsOpen, configAsk, mapOver, notificationsOpen,
    computerOpen, inspectorOpen, activityOpen, routinesFocus, instances,
    shortcutsOpen, webPanelId, appSettingsOpen, notice, error,
  } = useStoreSelector((s) => ({
    config: s.config,
    bots: s.bots,
    groups: s.groups,
    notifications: s.notifications,
    forkPanel: s.forkPanel,
    hydrated: s.hydrated,
    connected: s.connected,
    activeView: s.activeView,
    behind: s.behind,
    selectedId: s.selectedId,
    newChat: s.newChat,
    pluginsOpen: s.pluginsOpen,
    settingsOpen: s.settingsOpen,
    configAsk: s.configAsk,
    mapOver: s.mapOver,
    notificationsOpen: s.notificationsOpen,
    computerOpen: s.computerOpen,
    inspectorOpen: s.inspectorOpen,
    activityOpen: s.activityOpen,
    routinesFocus: s.routinesFocus,
    instances: s.instances,
    shortcutsOpen: s.shortcutsOpen,
    webPanelId: s.webPanelId,
    appSettingsOpen: s.appSettingsOpen,
    notice: s.notice,
    error: s.error,
  }), sameFields);
  useTeamChats();
  const needsYou = needsYouVersion(bots, groups, notifications);
  useTeamPeopleLoader(config, needsYou);
  useInboxLoader(`${inboxVersion(bots) ?? ""}|${needsYou}`);
  useEffect(() => { refreshPublishedApps(); }, []);
  const inboxReady = useInboxReady();
  const inboxPanel = useInboxPanel();
  const inboxShown = inboxPanel.open && inboxReady;
  // A Switch AI pick lands once its stopped turn's chat is idle, wherever the person is by then.
  useAiSwitchKeeper({ bots, dispatch });
  const showThreads = useShowThreads();
  const unreadCount =
    bots.filter((bot) => !bot.hidden && !isPlaceId(bot.id)).reduce((sum, bot) => sum + botUnreadCount(bot), 0) +
    groups.filter((group) => group.unread).length;
  const twoSidePanelsFit = useMediaQuery(TWO_SIDE_PANELS_FIT, true);
  const sidebarAndPanelFit = useMediaQuery(SIDEBAR_AND_PANEL_FIT, true);
  const sidebarAndNarrowPanelFit = useMediaQuery(SIDEBAR_AND_NARROW_PANEL_FIT, true);
  const sidebarInline = useMediaQuery(SIDEBAR_INLINE, false), [listOpen] = useBotListOpen();
  useEffect(() => {
    if (!sidebarInline && forkPanel) dispatch({ type: "closeForkPanel" });
  }, [sidebarInline, forkPanel, dispatch]);
  useRememberedSidePanel({ activeView, computerOpen, inspectorOpen, appSettingsOpen }, dispatch, { enabled: sidebarInline, inspector: true });
  useConnectLink(dispatch);
  useExternalChatLinks({ hydrated, read: store.state }, dispatch);
  usePresence({ hydrated, language: config?.language, read: store.state }, dispatch);
  useTeamPresence({ activeView, selectedId, bots, groups });
  usePageLanguage(effectiveLanguage(useLanguageChoice(), config?.language));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const previousViewRef = useRef(activeView);
  const freshPending = useRef(new Set<string>());
  const calendarOriginRef = useRef<"web-panel" | null>(null);
  const loading = loadingLine({ connected, hydrated: hydrated === true, developer: import.meta.env.DEV });
  const canCreateBot = useServerGrants("bots.create");
  const group = groups.find((g) => g.id === selectedId);
  const bot = group ? undefined : (bots.find((b) => b.id === selectedId) ?? bots[0]);
  const chatBot = useMemo(() => bot && newChatBot(bot, newChat), [bot, newChat]);
  // A switch to a conversation still being read keeps the chat on screen until it lands (hooks/use-switch-hold).
  const drawnChat = usePrefetchedSwitch(chatBot);
  useReadAhead(store.state);
  const shownChat = useSwitchHold(activeView === "chat" ? drawnChat : undefined, (id) => bots.find((held) => held.id === id)) ?? drawnChat;
  const { open: drawerOpen, show: openDrawer, hide: hideDrawer, noteAction: noteDrawerAction, back: drawerBack, backSteps: drawerBackSteps } = useBotListDrawer({ selectedId, botThread: chatBot?.threadId, groupThread: group?.threadId,
    view: activeView, pluginsOpen, settingsOpen: configAsk !== null, ready: hydrated === true });
  const closeDrawer = useCallback(() => { hideDrawer(); menuButtonRef.current?.focus(); }, [hideDrawer]);
  const notificationFeed = useNotificationFeed();
  const advanced = useAdvancedMode(), skillBurger = useFeature("skillBurger"), roomFeed = useRoomFeed(group);
  // A thread opened from a room's feed sits beside it while both fit, and takes the feed's place when they don't.
  const feedThreadFull = useFeedThreadFull(group && roomFeed && sidebarInline && forkPanel?.kind === "group" && forkPanel.ownerId === group.id ? forkPanel.threadId : null);
  const roomPanelOpen = useRoomPanelShown({ group, state: { selectedId, activeView, settingsOpen }, simple: !advanced });
  const roomData = useRoomData();
  const appPreview = useAppPreview();
  const filePreview = useFilePreview();
  const previewBeside = previewHoldsChatSide(activeView, appPreview, filePreview);
  const sidePanels: OpenSidePanels = {
    simple: !advanced, bot: Boolean(bot) && settingsOpen, room: roomPanelOpen, inbox: inboxShown, inboxWide: inboxPanel.wide === true,
    notifications: notificationFeed && notificationsOpen,
    wide: (Boolean(bot) && (computerOpen || inspectorOpen || activityOpen)) || Boolean(forkPanel) || previewBeside,
  };
  const panelOpen = anySidePanel(sidePanels);
  // On a phone, back closes the open list or side panel, and from a chat picked in the list goes back to the list.
  const phoneLayout = useMediaQuery(PHONE_LAYOUT, false);
  const calendarFocus = activeView === "routines" && routinesFocus.view === "calendar";
  const preview = activeView === "chat" && (appPreview !== null || filePreview !== null);
  // Someone with a single bot opens on its conversation, which is their first screen until they go to the Studio.
  const viewerEmail = useViewerEmail();
  const [studioSeen, setStudioSeen] = useState(false);
  if (!studioSeen && hydrated && activeView === "studio") setStudioSeen(true);
  const opensOnChat = !studioSeen && homeFor(bots, viewerEmail, null).view === "chat";
  const layers = useSyncExternalStore(subscribePhoneLayers, phoneLayerCount);
  const backPlace = { layers, calendar: calendarFocus, drawerOpen, panelOpen, preview, appsPage: pluginsOpen, drawerSteps: drawerBackSteps, home: stepsHome({ activeView, behind }, opensOnChat) };
  /** Automations opened from a web panel go back to it. */
  const toWebPanel = useCallback(() => {
    if (activeView !== "routines" || calendarOriginRef.current !== "web-panel" || !webPanelId) return false;
    dispatch({ type: "showWebPanel", id: webPanelId });
    return true;
  }, [dispatch, activeView, webPanelId]);
  const stepBack = () => {
    const step = phoneBackStep(backPlace);
    if (step === "calendar") return dispatch({ type: "showRoutines", view: "list", botId: routinesFocus.botId });
    if (step === "home") return toWebPanel() || dispatch({ type: activeView === "chat" ? "showStudio" : "leavePage" });
    if (step === "layer") return phoneLayerBack();
    if (step === "apps-page") dispatch({ type: "togglePlugins", open: false });
    if (step !== "panels") return drawerBack();
    closeSidePanels(dispatch);
    dispatch({ type: "toggleNotifications", open: false });
    dispatch({ type: "closeForkPanel" });
    closeRoomPanel();
    closeInbox();
    closeAppPreview();
    closeFilePreview();
  };
  usePhoneBack(phoneLayout, phoneBackSteps(backPlace), stepBack);
  // The button in the corner does what the phone's own back does; on the first screen it opens the bot list.
  const cornerGoesBack = phoneLayout && !drawerOpen && phoneBackSteps(backPlace) > 0;
  // A 320 panel leaves room for the open sidebar from 1096 up; a wider one from 1280. Narrower, the sidebar folds.
  const collapseSidebar = sidebarFoldsForPanel(sidePanels, { wide: sidebarAndPanelFit, narrow: sidebarAndNarrowPanelFit });
  // Open beside a panel below 1280, the sidebar keeps to 280 so the chat keeps its 440; Simple's bot panel never moves it.
  const sidebarBesidePanel = anySidePanel(panelsMovingSidebar(sidePanels)) && !sidebarAndPanelFit;
  const notificationTray = notificationFeed && !calendarFocus;

  // Only engines truly absent, never status checks that could not finish on a busy machine (onboarding.ts).
  const noEngines = noEnginesDue({ connected, instances });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || shortcutsOpen) return;
      if (shouldOpenKeyboardShortcuts(e)) {
        e.preventDefault();
        dispatch({ type: "toggleShortcuts", open: true });
        return;
      }
      if (isFocusComposerShortcut(e)) {
        // Only when there is a composer to go to: anywhere else the key stays the browser's.
        const composer = document.querySelector<HTMLTextAreaElement>('[data-tour="composer"] textarea:not([disabled])');
        if (composer) { e.preventDefault(); requestAnimationFrame(() => composer.focus()); }
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const visibleBots = shortcutBots(bots.filter((b) => !b.hidden), shownBotIds(document.querySelector("[data-sidebar-root]")));
      const step = e.shiftKey ? botCycleStep(e) : null;
      const newThreadKey = e.key.toLowerCase() === "t" && !e.shiftKey && !e.altKey;
      if (isStartFreshShortcut(e)) {
        const selected = bots.find((candidate) => candidate.id === selectedId && !candidate.hidden);
        if (
          !e.repeat && selected && chatBot && activeView === "chat"
          && canChat(selected) && !chatBot.switchingTo && startFreshRefusal(chatBot) === null
          && !freshPending.current.has(selected.id)
        ) {
          e.preventDefault();
          freshPending.current.add(selected.id);
          void api(`/api/bots/${selected.id}/start-fresh`, {
            method: "POST",
            body: JSON.stringify({ threadId: chatBot.threadId }),
          })
            .catch((cause: unknown) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }))
            .finally(() => freshPending.current.delete(selected.id));
        }
        return;
      }
      if ((e.key.toLowerCase() === "n" || newThreadKey) && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey || newThreadKey) {
          const selected = bots.find((candidate) => candidate.id === selectedId && !candidate.hidden);
          if (!e.repeat && selected && canChat(selected)) dispatch({ type: "newTask", botId: selected.id });
        } else {
          dispatch({ type: "newBot" });
        }
      } else if (/^[1-9]$/.test(e.key)) {
        const target = visibleBots[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          openBot(dispatch, target, showThreads);
        }
      } else if (step !== null) {
        const next = nextShortcutBot(visibleBots, selectedId, step);
        if (next) {
          e.preventDefault();
          openBot(dispatch, next, showThreads);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bots, selectedId, activeView, shortcutsOpen, chatBot, showThreads, dispatch]);

  useThreadCycleKeys();
  useReadShownChatOnFocus();
  useEffect(() => {
    showBrowserUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    if (!connected) return;
    void preloadConnectedApps(false, true).catch(() => {}); // a background read: a reconnect is nobody using a Cloud home
  }, [connected]);
  useUsageSnapshot();

  useEffect(() => preloadScreens(), []);

  useEffect(() => {
    if (activeView === "routines" && previousViewRef.current !== "routines") {
      calendarOriginRef.current = previousViewRef.current === "web-panel" ? "web-panel" : null;
    }
    previousViewRef.current = activeView;
  }, [activeView]);

  const closeCalendar = useCallback(() => {
    if (!toWebPanel()) dispatch(behind === "studio" ? { type: "leavePage" } : { type: "select", id: selectedId });
  }, [dispatch, behind, selectedId, toWebPanel]);
  const closeChat = useCallback(() => dispatch({ type: "showStudio" }), [dispatch]);
  const backToChat = useCallback(() => dispatch({ type: "showChat" }), [dispatch]);
  const openCalendarRoom = useCallback((id: string) => {
    dispatch({ type: "select", id });
  }, [dispatch]);

  // A conversation on screen says its own errors; anywhere else, or behind a window, the app does.
  const conversationShowsError = activeView === "chat" && (group ? !feedThreadFull : Boolean(bot))
    && !appSettingsOpen && !pluginsOpen && !(phoneLayout && panelOpen);

  const page: ReactNode = activeView === "web-panel" ? <WebPanelPage />
    : activeView === "skill-burgers" && skillBurger ? <SkillBurgersPage />
    : activeView === "published-apps" ? <PublishedAppsPage />
    : activeView === "announcements" ? <AnnouncementsPage />
    : activeView === "team-files" && config?.team ? <TeamFilesPage />
    : activeView === "routines" ? <TriggersPage onBack={closeCalendar} onOpenRoom={openCalendarRoom} />
    : null;
  const conversation: ReactNode = group && roomFeed ? (feedThreadFull ? <ForkPanel full /> : <RoomFeedView key={group.id} group={group} />)
    : group ? <GroupView key={group.id} group={group} />
    : bot ? <HandoffExchangeHost bot={shownChat ?? bot}><ChatView bot={shownChat ?? bot} /></HandoffExchangeHost>
    : null;
  // With nobody to show or talk to, the map waits: for the server, and for an AI to work with.
  const mapAlone = activeView === "studio" && hydrated === true && (Boolean(conversation) || !noEngines);

  const strips = <>
    <LiveConnectionStrip connected={connected} hydrated={hydrated === true} />
    <LazyAppNotices quiet={paletteOpen || drawerOpen} viewer={viewer} />
  </>;
  return (
    <div data-look="app" className="flex h-full flex-col" onClickCapture={drawerOpen ? noteDrawerAction : undefined} onKeyDownCapture={drawerOpen ? noteDrawerAction : undefined}>
      <LazyPublishTemplateHost />
      {strips}
      {!conversationShowsError && <ShellErrorBanner message={error} onDismiss={() => dispatch({ type: "error", message: null })} />}
      <div className="relative flex min-h-0 flex-1 overflow-x-clip">
      {!calendarFocus && <button
        type="button"
        ref={menuButtonRef}
        data-phone-corner
        aria-label={t(cornerGoesBack ? "rail.back" : "app.openBotList")}
        aria-expanded={cornerGoesBack ? undefined : drawerOpen}
        onClick={cornerGoesBack ? stepBack : openDrawer}
        className="absolute left-3 top-3 z-30 rounded-md p-1.5 text-ink-secondary hover:bg-raised hover:text-ink max-md:flex max-md:size-10 max-md:items-center max-md:justify-center max-md:rounded-full max-md:border max-md:border-hairline max-md:bg-card max-md:p-0 max-md:text-ink md:hidden"
      >
        {cornerGoesBack ? <ChevronLeft size={20} aria-hidden="true" className="rtl:-scale-x-100" /> : <Menu size={18} aria-hidden="true" />}
      </button>}
      {drawerOpen && !calendarFocus && (
        <div
          aria-hidden
          onMouseDown={(e) => e.target === e.currentTarget && hideDrawer()}
          className="absolute inset-0 z-30 bg-black/50 md:hidden"
        />
      )}
      {!calendarFocus && sidebarInline && <StudioRail />}
      {!calendarFocus && <Sidebar
        shown={listOpen}
        collapseToIcons={collapseSidebar}
        besidePanel={sidebarBesidePanel}
        open={drawerOpen}
        onClose={closeDrawer}
      />}
      <div className="contents">
      <div className="contents">
      {page ?? (mapAlone || (activeView !== "studio" && conversation) ? (
        <StudioShell chat={mapAlone ? null : conversation} sidePanel={sidePanels.bot || sidePanels.room || sidePanels.wide} onCloseChat={closeChat} mapOver={mapOver} onBackToChat={backToChat} />
      ) : noEngines ? (
        <NoEngines />
      ) : (
        <main data-app-loading={loading.text} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-app text-ink-secondary">
          <div className="w-full max-w-md"><ChatNotice notice={notice} /></div>
          {loading.busy && <Loader2 size={20} className="animate-spin" />}
          <div className="text-[14px]">{t(loading.text)}</div>
          {!loading.busy && canCreateBot && (
            <button type="button" className="ui-button ui-button-primary" onClick={() => dispatch({ type: "newBot" })}>{t("sidebar.newBot")}</button>
          )}
          {loading.command && (
            <div className="text-[12px]">
            {t("app.loading.startServer")} <code className="rounded bg-raised px-1.5 py-0.5">pnpm dev:server</code>
            </div>
          )}
        </main>
      ))}
      {/* Sibling panels need distinct keys: two keyed `bot.id` collide in React's keyed reconciliation. */}
      {computerOpen && bot && !isPlaceId(bot.id) && (
        <ComputerPanel
          key={`computer:${bot.id}`}
          bot={bot}
        />
      )}
      <AppPreviewPanel />
      <FilePreviewPanel threadId={group?.threadId ?? bot?.threadId} />
      {forkPanel && sidebarInline && !feedThreadFull && <ForkPanel />}
      {(!forkPanel || roomData) && roomPanelOpen && group && (
        roomData ? <RoomDataPanel key={`room-data:${group.id}`} group={group} data={roomData} overlay={notificationFeed && notificationsOpen && !twoSidePanelsFit} />
          : <RoomPanel key={`room:${group.id}`} group={group} overlay={notificationFeed && notificationsOpen && !twoSidePanelsFit} />
      )}
      {!forkPanel && inspectorOpen && bot && !isPlaceId(bot.id) && <InspectorPanel key={bot.threadId} bot={bot} />}
      {activityOpen && bot && !isPlaceId(bot.id) && <ActivityPanel key={`activity:${bot.id}`} bot={bot} />}
      {inboxShown && <InboxPanel />}
      {notificationTray && notificationsOpen && <NotificationsPanel />}
      {notificationTray && <NotificationRail />}
      </div>
      </div>
      {appSettingsOpen && <SettingsModal />}
      {pluginsOpen && <PluginsPanel />}
      <AppGrantNotice />
      {shortcutsOpen && (
        <KeyboardShortcutsModal
          open={shortcutsOpen}
          onClose={() => dispatch({ type: "toggleShortcuts", open: false })}
        />
      )}
      {/* After the modals: same z-50 tier, so DOM order keeps the palette on top. */}
      <CommandPalette onOpenChange={setPaletteOpen} />
      </div>
    </div>
  );
}

function AppLoadSignal() {
  useAppLoadSignal();
  return null;
}

/** Tells this page's analytics what the server's privacy switches are, each time its settings arrive. */
function ServerPrivacy() {
  const { loaded, sent, offTheGrid, usageData, usageDataForcedBy, dailyCheckin } = useStoreSelector((s) => ({ loaded: s.config !== null, sent: Boolean(s.config?.privacy),
    offTheGrid: s.config?.privacy?.offTheGrid === true, usageData: s.config?.privacy?.usageData !== false, usageDataForcedBy: s.config?.privacy?.usageDataForcedBy,
    dailyCheckin: s.config?.privacy?.dailyCheckin !== false }), sameFields);
  useEffect(() => {
    if (loaded) serverPrivacyArrived(sent ? { offTheGrid, usageDataChoice: usageData, dailyCheckinChoice: dailyCheckin, usageData, dailyCheckin,
      ...(usageDataForcedBy ? { usageDataForcedBy } : {}) } : undefined);
  }, [loaded, sent, offTheGrid, usageData, usageDataForcedBy, dailyCheckin]);
  return null;
}

function Application() {
  useEffect(() => {
    initAnalytics();
  }, []);
  const viewer = useWelcomeViewer();
  return (
    <StoreProvider>
      <AppLoadSignal />
      <ServerPrivacy />
      <ThreadRefsProvider>
        <Shell viewer={viewer} />
      </ThreadRefsProvider>
      <LazyWelcomeGate viewer={viewer} />
      <LazyDmzBotWelcome viewer={viewer} />
      <NewBotNameHost />
      <NewBotLimitsHost />
      <LazyGuidedTour />
      <LiveCallHost />
      <LazyFirstConversationTour quiet={spotlightsQuiet(viewer)} />
    </StoreProvider>
  );
}

export default function App() {
  const ended = useSessionEnded();
  // Reloading lets main.tsx read the session again and open the server's sign-in.
  useEffect(() => { if (ended) location.reload(); }, [ended]);
  if (ended) return null;
  return <Application />;
}
