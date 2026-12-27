import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Link2, Monitor, Workflow, X, type LucideIcon } from "lucide-react";
import { useIdentity } from "@/identity/use-identity";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { browsingSiteOf, openBotBrowser, useMapBrowsing } from "@/lib/map-browsing";
import { computerForBot, currentActivity, shownComputerState, useMapComputers, useShowComputers } from "@/lib/map-computers";
import type { StudioLook } from "@/lib/studio/detail";
import { buildTeamMapEdges, type TeamMapEdge, type TeamMapSnapshot } from "@/lib/team-map";
import { useShowThreads } from "@/lib/thread-preferences";
import { useCan } from "@/lib/use-permission";
import { formatTime, openBot, openThread, type Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import type { MapComputer } from "../../../shared/map-computer";
import type { TeamComputer } from "../../../shared/team-computer";
import { AgentLinksDialog } from "../agent-links/AgentLinks";
import { CanvasComputers } from "../CanvasComputers";
import type { BotShow } from "./BotNode";

const NO_SCREENS: ReadonlySet<string> = new Set();
const nothing = () => {};

export interface ActivityExtras {
  /** The bots whose computer has a place on their card, by node id; the same set while it does not change. */
  screens: ReadonlySet<string>;
  /** `bots` with their computers and the sites they browse. */
  dressed: ReadonlyMap<string, BotShow>;
  /** Opens the links between agents; left out for who is not signed in. */
  manageLinks?: () => void;
  /** For the bar over the map. */
  controls: ReactNode;
  /** Beside the map. */
  panel: ReactNode;
}

/** What the looks of activity and of links have besides the tree: the bots' computers, their browsers, who hands work
 * to whom, and the links' own dialog. `near`: close enough for a screen to be read. */
export function useActivityExtras({ shown, look, near, bots, list, activity }: {
  shown: boolean;
  look: StudioLook;
  near: boolean;
  bots: ReadonlyMap<string, BotShow>;
  list: readonly Bot[];
  activity: TeamMapSnapshot;
}): ActivityExtras {
  const dispatch = useStoreDispatch(), showThreads = useShowThreads(), manages = useCan("bots.manage") === true, signedIn = useIdentity().status === "server";
  const { instances, starts } = useStoreSelector((state) => ({ instances: state.instances, starts: state.computerStarts }), sameFields);
  const active = look === "activity";
  // Once opened it stays: taken apart, it gives back the desktop the person is using.
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  const [side, setSide] = useState<"desktops" | "handoffs" | null>(null), [linking, setLinking] = useState(false);
  const openLinks = useCallback(() => setLinking(true), []), manageLinks = signedIn ? openLinks : undefined;
  const closeSide = useCallback(() => setSide(null), []);

  const [team, setTeam] = useState<readonly TeamComputer[]>([]);
  const any = list.some((bot) => !bot.hidden && bot.computer === "cloud" && bot.cloudBackend !== "vps") || team.some(({ general }) => general);
  const { show, loaded, choose } = useShowComputers(any), wanted = active && loaded && show;
  const { computers, frames } = useMapComputers(shown && near && wanted);
  const busy = list.filter((bot) => bot.busy && !bot.hidden).map(({ id }) => id).join(" ");
  const sites = useMapBrowsing(shown && active && manages && busy !== "", busy);

  const withScreen = wanted ? [...bots].flatMap(([node, { bot }]) => (bot && computerForBot(computers, bot.id) ? [node] : [])).join(" ") : "";
  const screens = useMemo(() => (withScreen ? new Set(withScreen.split(" ")) : NO_SCREENS), [withScreen]);
  const open = useCallback(({ kind, id }: MapComputer) => { if (kind === "team") setSide("desktops"); else dispatch({ type: "toggleComputer", open: true, botId: id }); }, [dispatch]);

  // A bot is drawn again only for something of its own.
  const held = useRef(new Map<string, { show: BotShow; mark: string; out: BotShow }>());
  const dressed = useMemo(() => {
    if (!active) return bots;
    const byId = new Map(list.map((bot) => [bot.id, bot])), next: typeof held.current = new Map();
    for (const [node, one] of bots) {
      const { bot } = one, computer = bot && screens.has(node) ? computerForBot(computers, bot.id) : undefined, site = bot && browsingSiteOf(bot, sites);
      const users = computer?.botIds.flatMap((id) => byId.get(id) ?? []) ?? [];
      const state = computer && shownComputerState(computer, users, starts), url = computer && Object.hasOwn(frames, computer.id) ? frames[computer.id]!.url : undefined;
      const doing = computer && currentActivity(users.find((user) => user.busy), instances), mark = JSON.stringify([computer?.id, computer?.name, state, url, doing, site]), before = held.current.get(node);
      next.set(node, before?.show === one && before.mark === mark ? before : { show: one, mark, out: computer || site ? { ...one,
        ...(computer && { computer: { computer, state: state!, url, activity: doing, onOpen: () => open(computer) } }),
        ...(bot && site && { browsing: { site, onOpen: (opener, keyboard) => openBotBrowser(dispatch, bot, showThreads, opener, keyboard) } }) } : one });
    }
    held.current = next;
    return new Map([...next].map(([node, { out }]) => [node, out]));
  }, [active, bots, list, screens, computers, frames, sites, starts, instances, open, dispatch, showThreads]);

  const edges = useMemo(() => (active ? buildTeamMapEdges([...list], activity) : []), [active, list, activity]);
  const toggle = (which: "desktops" | "handoffs") => () => setSide(side === which ? null : which);
  return {
    screens, dressed, manageLinks,
    controls: active ? <>
      <Control icon={Monitor} pressed={show} onClick={() => choose(!show)} title={t("canvas.showComputersHint")}>{t("canvas.showComputers")}</Control>
      <Control expanded={side === "desktops"} onClick={toggle("desktops")}>{t("canvas.computers")}</Control>
      {edges.length > 0 && <Control icon={Workflow} expanded={side === "handoffs"} onClick={toggle("handoffs")}>{`${t("canvas.whoHandsOn")} · ${edges.length}`}</Control>}
      {any && show && !near && <span className="text-[13px] leading-[18px] text-ink-secondary">{t("studio.screensCloser")}</span>}
    </> : look === "links" && manageLinks && <Control icon={Link2} onClick={manageLinks}>{t("studio.manageLinks")}</Control>,
    panel: <>
      {visited && <CanvasComputers open={active && side === "desktops"} createRequest={0} drop={null} sections={[{ key: "", name: t("org.bots.noGroup") }]} onClose={closeSide} onDropHandled={nothing} onChange={setTeam} />}
      {active && side === "handoffs" && edges.length > 0 && <Handoffs edges={edges} bots={list} onClose={closeSide} />}
      {linking && <AgentLinksDialog onClose={() => setLinking(false)} />}
    </>,
  };
}

function Control({ icon: Icon, pressed, expanded, title, onClick, children }: { icon?: LucideIcon; pressed?: boolean; expanded?: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} title={title} aria-pressed={pressed} aria-expanded={expanded}
    className={cn("flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[13px] leading-[18px] hover:bg-ink/[0.06] hover:text-ink touch:py-3", pressed || expanded ? "bg-ink/[0.1] text-ink" : "text-ink-secondary")}>
    {Icon && <Icon size={16} aria-hidden className="shrink-0" />}{children}
  </button>;
}

const STATE = { running: "canvas.edge.working", queued: "canvas.edge.queued", connected: "canvas.edge.connected" } as const;

/** Who hands work to whom: what is under way first, then what is waiting, then what was. */
function Handoffs({ edges, bots, onClose }: { edges: readonly TeamMapEdge[]; bots: readonly Bot[]; onClose: () => void }) {
  const store = useStoreRef(), showThreads = useShowThreads(), close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus();
    return () => { if (opener?.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true }); };
  }, []);
  const go = ({ groupId, threadId }: TeamMapEdge, target: Bot) => {
    if (groupId) store.dispatch({ type: "select", id: groupId });
    else if (threadId) openThread(store.dispatch, { botId: target.id, threadId }, store.state(), showThreads);
    else openBot(store.dispatch, target, showThreads);
  };
  return <aside data-studio-handoffs aria-label={t("canvas.whoHandsOn")} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}
    className="flex w-[300px] max-w-[90vw] shrink-0 flex-col border-s border-hairline bg-panel max-sm:absolute max-sm:inset-y-0 max-sm:end-0 max-sm:z-30 max-sm:shadow-lg">
    <header className="flex items-center gap-2 border-b border-hairline px-4 py-2">
      <h2 className="min-w-0 flex-1 text-[13px] font-medium leading-[18px]">{t("canvas.whoHandsOn")}</h2>
      <button ref={close} type="button" className="ui-icon-button" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}><X size={16} aria-hidden /></button>
    </header>
    <ul className="min-h-0 flex-1 overflow-y-auto p-2">
      {edges.map((edge) => {
        const source = bots.find(({ id }) => id === edge.sourceBotId), target = bots.find(({ id }) => id === edge.targetBotId);
        return source && target && <li key={`${source.id}:${target.id}`}><button type="button" title={edge.reason} onClick={() => go(edge, target)} className="flex w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-start hover:bg-ink/[0.06]">
          <span className="flex w-full min-w-0 items-center gap-1.5 text-[13px] font-medium leading-[18px] text-ink">
            <bdi className="truncate">{source.name}</bdi><ArrowRight size={12} aria-hidden className="shrink-0 text-ink-secondary rtl:-scale-x-100" /><bdi className="truncate">{target.name}</bdi>
          </span>
          <span className="text-[12px] leading-4 text-ink-secondary">{edge.state === "connected" && edge.lastAt ? formatTime(edge.lastAt) : t(STATE[edge.state])}</span>
          {edge.reason && <span dir="auto" className="line-clamp-2 w-full text-[12px] leading-4 text-ink-secondary">{edge.reason}</span>}
        </button></li>;
      })}
    </ul>
  </aside>;
}
