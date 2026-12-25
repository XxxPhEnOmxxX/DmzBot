import { isPlaceId } from "../../shared/place-ids";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link2, ArrowRight, Box, Monitor, Network, Plus, Users, UsersRound, X } from "lucide-react";

import { api, formatTime, openBot, openThread, type Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import {
  EMPTY_TEAM_MAP_SNAPSHOT,
  buildTeamMapEdges,
  buildTeamMapSections,
  teamMapBotCount,
  type TeamMapEdge,
  type TeamMapSnapshot,
} from "@/lib/team-map";
import { canChat } from "@/lib/can-chat";
import { cn } from "@/lib/cn";
import { useShowThreads } from "@/lib/thread-preferences";
import { TeamCanvas } from "./TeamCanvas";
import { GroupTree } from "./GroupTree";
import { Segmented } from "./SettingsPrimitives";
import { orgTree } from "@/lib/org-tree";
import { useOrgView } from "@/lib/use-org-view";
import { useOpenTreeBot } from "./SidebarGroups";
import { AgentLinksDialog } from "./agent-links/AgentLinks";
import { useIdentity } from "@/identity/use-identity";
import { InterDepartmentDialog, REACH_LABEL } from "./InterDepartmentDialog";
import { stricterReach } from "../../shared/department-reach";
import { TeamDialog } from "./TeamDialog";
import { GeneralContextDialog } from "./GeneralContextDialog";
import { TeamMemoryDialog } from "./TeamMemoryDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { t } from "@/lib/i18n";
import { CanvasComputers } from "./CanvasComputers";
import { useMapComputers, useShowComputers } from "@/lib/map-computers";
import { useMapBrowsing } from "@/lib/map-browsing";
import { MapComposer } from "./MapComposer";
import { useCan } from "@/lib/use-permission";
import { openBotSettings } from "./bot-panel/panel-link";
import type { TeamComputer } from "../../shared/team-computer";

export function EdgeRow({ edge, bots }: { edge: TeamMapEdge; bots: Bot[] }) {
  const store = useStoreRef();
  const showThreads = useShowThreads();
  const source = bots.find((bot) => bot.id === edge.sourceBotId);
  const target = bots.find((bot) => bot.id === edge.targetBotId);
  if (!source || !target) return null;
  const live = edge.state !== "connected";
  return (
    <button
      onClick={() => {
        if (!edge.groupId && edge.threadId) openThread(store.dispatch, { botId: target.id, threadId: edge.threadId }, store.state(), showThreads);
        else if (edge.groupId) store.dispatch({ type: "select", id: edge.groupId });
        else openBot(store.dispatch, target, showThreads);
      }}
      className="flex w-full items-center gap-3 rounded-xl border border-hairline/40 bg-card px-3 py-2.5 text-left transition hover:bg-raised/50"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate text-[13px] font-medium text-ink">{source.name}</span>
        <ArrowRight size={13} className={cn("shrink-0", live ? "text-accent" : "text-ink-secondary")} />
        <span className="truncate text-[13px] font-medium text-ink">{target.name}</span>
      </div>
      {edge.reason && <span className="max-w-[220px] truncate text-[12px] text-ink-secondary">{edge.reason}</span>}
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-[11px] font-medium",
          edge.state === "running"
            ? "bg-success/15 text-success"
            : edge.state === "queued"
              ? "bg-warning/15 text-warning"
              : "bg-control text-ink-secondary",
        )}
      >
      {edge.state === "running" ? t("canvas.edge.working") : edge.state === "queued" ? t("canvas.edge.queued") : edge.lastAt ? formatTime(edge.lastAt) : t("canvas.edge.connected")}
      </span>
    </button>
  );
}


/** How long a card acknowledges a message sent from the map; its border fades within this. */
const SENT_HIGHLIGHT_MS = 1_400;

export function TeamMapPage() {
  const dispatch = useStoreDispatch();
  const state = useStoreSelector((store) => ({
    departmentMeta: store.departmentMeta,
    config: store.config,
    bots: store.bots,
    sections: store.sections,
    groups: store.groups,
    selectedId: store.selectedId,
    settingsOpen: store.settingsOpen,
  }), sameFields);
  const admin = useCan("bots.manage");
  const [snapshot, setSnapshot] = useState<TeamMapSnapshot>(EMPTY_TEAM_MAP_SNAPSHOT);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [contextEditor, setContextEditor] = useState<{ section: string; label: string } | null>(null);
  const [memoryEditor, setMemoryEditor] = useState<{ section: string; label: string } | null>(null);
  const [teamEditor, setTeamEditor] = useState<{ section?: string; rename?: boolean } | null>(null);
  const [coordinationOpen, setCoordinationOpen] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const shared = useIdentity().status === "server";
  // With groups there are two readings of the team: the map of departments, and the tree of every group.
  const org = useOrgView();
  const [view, setView] = useState<"map" | "groups">("map");
  const asGroups = view === "groups" && !!org?.units.length;
  const openTreeBot = useOpenTreeBot();
  const reach = stricterReach(state.departmentMeta.coordination.reach, state.departmentMeta.ruleFloor), coordinationSet = reach !== "open" || state.departmentMeta.coordination.enabled;
  const mapCoordination = useMemo(() => ({ ...state.departmentMeta.coordination, reach }), [state.departmentMeta.coordination, reach]);
  const [deletingTeam, setDeletingTeam] = useState<string | null>(null);
  const [computersOpen, setComputersOpen] = useState(false);
  const [createComputerRequest, setCreateComputerRequest] = useState(0);
  const [computers, setComputers] = useState<TeamComputer[]>([]);
  const [computerDrop, setComputerDrop] = useState<{ id: string; section: string } | null>(null);
  const clearComputerDrop = useCallback(() => setComputerDrop(null), []);
  const [pendingMove, setPendingMove] = useState<{ bot: Bot; destination: string; resolve: (moved: boolean) => void } | null>(null);
  const pendingMoveRef = useRef(pendingMove);
  pendingMoveRef.current = pendingMove;
  useEffect(() => () => pendingMoveRef.current?.resolve(false), []);
  // On a Team Cloud the map is the team's: a bot nobody else can use (a person's own, one not shared yet) stays under "Just me".
  const bots = useMemo(() => state.bots.filter((bot) => !bot.hidden && !isPlaceId(bot.id)), [state.bots]);
  const sections = useMemo(() => {
    const names = [...new Set([...(state.sections ?? []), ...state.groups.flatMap((group) => group.section ? [group.section] : [])])];
    const order = (key: string) => key === "" ? -1 : names.includes(key) ? names.indexOf(key) : names.length;
    return buildTeamMapSections(bots, names).sort((a, b) => order(a.key) - order(b.key));
  }, [bots, state.sections, state.groups]);
  const edges = useMemo(() => buildTeamMapEdges(bots, snapshot), [bots, snapshot]);
  const anyComputer = bots.some((bot) => bot.computer === "cloud" && bot.cloudBackend !== "vps") || computers.some((computer) => computer.section !== null);
  const { show: showComputers, loaded: computersChoiceLoaded, choose: setShowComputers } = useShowComputers(anyComputer);
  const mapComputers = useMapComputers(computersChoiceLoaded && showComputers);
  const busyBotIds = bots.filter((bot) => bot.busy).map((bot) => bot.id).join(" ");
  const browsingSites = useMapBrowsing(admin === true && busyBotIds !== "", busyBotIds);
  const [taggedBotIds, setTaggedBotIds] = useState<string[]>([]);
  const [sent, setSent] = useState<{ botIds: string[]; key: number } | null>(null);
  const sentTimer = useRef<number | undefined>(undefined);
  const acknowledgeSent = useCallback((botIds: string[]) => {
    window.clearTimeout(sentTimer.current);
    setSent((previous) => ({ botIds, key: (previous?.key ?? 0) + 1 }));
    sentTimer.current = window.setTimeout(() => setSent(null), SENT_HIGHLIGHT_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(sentTimer.current), []);
  // The composer writes, so it offers and counts only the bots this person may talk to; the cards show them all.
  const chatBots = useMemo(() => bots.filter(canChat), [bots]);
  const composerTeams = useMemo(() => sections.map((section) => ({ key: section.key, name: section.name, count: [...section.chiefs, ...section.members].filter(canChat).length })), [sections]);

  // `background`: the 3-second poll, which never wakes a Cloud home that went to sleep.
  const refresh = useCallback(async (background = false) => {
    try {
      setSnapshot(await api("/api/team-map", background ? { background } : undefined));
      setRefreshError(null);
    } catch (requestError) {
      setRefreshError(requestError instanceof Error ? requestError.message : String(requestError));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const moveBot = async (bot: Bot, destination: string) => {
    setError(null);
    try {
      const result: { sections: string[]; bots: Bot[] } = await api("/api/sidebar-sections", {
        method: "POST", body: JSON.stringify({ name: destination, botIds: [bot.id] }),
      });
      dispatch({ type: "sections", sections: result.sections });
      for (const patched of result.bots) dispatch({ type: "botPatched", bot: patched });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    }
  };

  const requestMove = (bot: Bot, destination: string) => new Promise<boolean>((resolve) => {
    pendingMoveRef.current?.resolve(false);
    setPendingMove({ bot, destination, resolve });
  });
  const cancelMove = useCallback(() => {
    pendingMoveRef.current?.resolve(false);
    setPendingMove(null);
  }, []);

  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink">
      <header className="relative flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hairline/40 px-6 py-4 max-md:pl-12">
        <div>
          <div className="flex items-center gap-2.5">
            <UsersRound size={18} className="text-ink-secondary" />
            <h1 className="text-[17px] font-semibold">{t("canvas.title")}</h1>
            <span className="ml-1 text-[11px] text-ink-secondary">{teamMapBotCount(bots.length)}</span>
          </div>
          <p className="mt-1 text-[12px] text-ink-secondary">{t("canvas.description")}</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {!!org?.units.length && <Segmented label={t("canvas.view.label")} value={view} onChange={setView} options={[{ value: "map", label: t("canvas.view.map") }, { value: "groups", label: t("canvas.view.groups") }]} />}
          <button data-coordination-open onClick={() => setCoordinationOpen(true)} className={cn("flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-[12px] font-medium transition-colors", coordinationSet ? "border-accent/40 bg-accent/10 text-accent" : "border-hairline/60 bg-panel text-ink-secondary hover:bg-control hover:text-ink")}>
            <Network size={14} />
            {coordinationSet ? t("team.coordination.buttonChoice", { choice: t(REACH_LABEL[reach]) }) : t("team.coordination.button")}
          </button>
          {shared && <button data-links-open onClick={() => setLinksOpen(true)} className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-hairline/60 bg-panel px-3 py-2 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-control hover:text-ink">
            <Link2 size={14} />{t("agentLinks.title")}
          </button>}
          {!asGroups && <button onClick={() => setShowComputers(!showComputers)} aria-pressed={showComputers} title={t("canvas.showComputersHint")}
            className={cn("flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-2 text-[12px] font-medium transition-colors", showComputers ? "border-accent/40 bg-accent/10 text-ink" : "border-hairline/60 bg-panel text-ink-secondary hover:bg-control hover:text-ink")}>
            <span aria-hidden className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", showComputers ? "bg-accent" : "bg-control")}>
              <span className={cn("absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-[left]", showComputers ? "left-3.5" : "left-0.5")} />
            </span>
            {t("canvas.showComputers")}
          </button>}
          <button onClick={() => setComputersOpen((value) => !value)} aria-label={t("canvas.computers")} aria-expanded={computersOpen} className="rounded-lg p-2 text-ink-secondary hover:bg-control hover:text-ink"><Monitor size={17} /></button>
          {admin === true && <details className="relative max-md:static" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.removeAttribute("open"); }} onKeyDown={(event) => {
            if (event.key === "Escape") { event.currentTarget.removeAttribute("open"); event.currentTarget.querySelector("summary")?.focus(); }
          }}>
            <summary aria-label={t("canvas.addToMap")} className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-hairline/60 bg-panel px-3 py-2 text-[12px] font-medium hover:bg-control [&::-webkit-details-marker]:hidden"><Plus size={14} /> {t("common.add")}</summary>
            <div className="absolute right-0 top-full z-40 mt-2 w-52 max-md:right-3 rounded-xl border border-hairline/60 bg-panel p-1.5 shadow-xl" onClick={(event) => {
              const details = event.currentTarget.closest("details"); details?.querySelector("summary")?.focus(); details?.removeAttribute("open");
            }}>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-[12px] hover:bg-control" onClick={() => setTeamEditor({})}><Users size={14} />{t("team.create")}</button>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-[12px] hover:bg-control" onClick={() => { setComputersOpen(true); setCreateComputerRequest((value) => value + 1); }}><Box size={14} />{t("canvas.cloudComputer")}</button>
            </div>
          </details>}
        </div>
      </header>
      {(error || refreshError) && <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-danger/20 bg-danger/10 px-6 py-2 text-[12px] text-danger">
        {error || refreshError}
        <button aria-label={t("common.close")} className="rounded p-1 hover:bg-danger/10" onClick={() => { setError(null); setRefreshError(null); }}><X size={14} /></button>
      </div>}
      <div className="relative flex min-h-0 flex-1">
      <div className="relative flex min-h-0 min-w-0 flex-1">
      {asGroups ? <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3"><div className="max-w-xl">
        <GroupTree nodes={orgTree(org!.units, bots)} label={t("canvas.view.groups")} onOpen={openTreeBot} />
      </div></div> : <>
      <TeamCanvas sections={sections} edges={edges} coordination={mapCoordination} canManage={admin === true} onMove={requestMove} taggedBotIds={taggedBotIds} browsingSites={browsingSites} sent={sent} bottomInset={chatBots.length ? 96 : 0}
        settling={!computersChoiceLoaded || (showComputers && !mapComputers.answered)}
        connectedBotIds={state.settingsOpen ? edges.flatMap((edge) => edge.sourceBotId === state.selectedId ? [edge.targetBotId] : edge.targetBotId === state.selectedId ? [edge.sourceBotId] : []) : []}
        onComputer={(bot) => openBotSettings(dispatch, "access", { botId: bot.id })}
        computers={showComputers && computersChoiceLoaded ? mapComputers.computers : undefined} computerFrames={mapComputers.frames}
        onOpenComputer={(computer) => computer.kind === "team" ? setComputersOpen(true) : dispatch({ type: "toggleComputer", open: true, botId: computer.id })}
        teamComputers={Object.fromEntries(computers.filter((computer) => computer.section !== null).map((computer) => [computer.section!, { name: computer.name, state: computer.state }]))}
        onTeamComputer={() => setComputersOpen(true)}
        onComputerDrop={(id, section) => { setComputersOpen(true); setComputerDrop({ id, section }); }}
        onInstructions={(section, label) => setContextEditor({ section, label })}
        onMemory={(section, label) => setMemoryEditor({ section, label })}
        onEditTeam={(section, rename) => setTeamEditor({ section, rename })}
        onDeleteTeam={setDeletingTeam}
        isEmpty={(key) => ![...state.bots, ...state.groups].some((record) => record.section?.trim() === key)} />
      {chatBots.length > 0 && <MapComposer bots={chatBots} teams={composerTeams} onTagged={setTaggedBotIds} onSent={acknowledgeSent} />}
      </>}
      </div>
      <CanvasComputers open={computersOpen} createRequest={createComputerRequest} drop={computerDrop} sections={sections.filter((section) => !section.key)}
        onClose={() => setComputersOpen(false)} onDropHandled={clearComputerDrop} onChange={setComputers} />
      </div>
      {edges.length > 0 && <details className="shrink-0 border-t border-hairline/40 bg-panel px-6 py-3">
        <summary className="cursor-pointer text-[12px] text-ink-secondary">{t("canvas.whoHandsOn")} · {edges.length}</summary>
        <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">{edges.slice(0, 12).map((edge) => <EdgeRow key={`${edge.sourceBotId}:${edge.targetBotId}`} edge={edge} bots={bots} />)}</div>
      </details>}
      {contextEditor && (
        <GeneralContextDialog
          section={contextEditor.section}
          label={contextEditor.label}
          onClose={() => setContextEditor(null)}
        />
      )}
      {teamEditor && <TeamDialog {...teamEditor} onClose={() => setTeamEditor(null)} />}
      {coordinationOpen && <InterDepartmentDialog onClose={() => setCoordinationOpen(false)} />}
      {linksOpen && <AgentLinksDialog onClose={() => setLinksOpen(false)} />}
      {memoryEditor && <TeamMemoryDialog key={memoryEditor.section} {...memoryEditor} onClose={() => setMemoryEditor(null)} />}
      <ConfirmDialog open={pendingMove !== null} tone="neutral" title={t("canvas.moveConfirmTitle", { name: pendingMove?.bot.name ?? t("canvas.bot"), team: pendingMove?.destination || t("settings.section.general") })}
        body={t("canvas.moveConfirmBody")}
        confirmLabel={t("canvas.moveConfirm") } onCancel={cancelMove} onConfirm={() => {
          const move = pendingMoveRef.current;
          if (!move) return;
          setPendingMove(null);
          void moveBot(move.bot, move.destination).then(() => move.resolve(true), () => move.resolve(false));
        }} />
      <ConfirmDialog open={deletingTeam !== null} title={t("team.deleteTitle", { name: deletingTeam ?? "" })}
        body={t("team.deleteKeepBotsSimple")}
        confirmLabel={t("team.delete")} onCancel={() => setDeletingTeam(null)} onConfirm={() => {
          const name = deletingTeam;
          setDeletingTeam(null);
          if (!name) return;
          void api(`/api/sidebar-sections?section=${encodeURIComponent(name)}`, { method: "DELETE" })
            .then(({ sections: names }) => dispatch({ type: "sections", sections: names }))
            .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
        }} />
    </main>
  );
}
