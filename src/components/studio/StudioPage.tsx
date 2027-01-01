import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useIdentity } from "@/identity/use-identity";
import { useViewerEmail } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { openGroup, type GroupRequest } from "@/lib/open-group";
import { heldOf, type BotState } from "@/lib/studio/bot-state";
import { brought, createCamera, MOVE_MS } from "@/lib/studio/camera";
import { createDetail, openedAt, sizeAt, treeAt, type StudioLook, isWorkLook } from "@/lib/studio/detail";
import { createHappenings, handedTo, newestReply } from "@/lib/studio/happenings";
import { areaOf, loadArea, saveArea, showsAny, viewOf } from "@/lib/studio/kept-area";
import type { OpenPlace } from "@/lib/studio/config/open-tree";
import { layoutTree } from "@/lib/studio/layout";
import { handedNow } from "@/lib/studio/lines";
import { loadOpened, openBots, saveOpened, type OpenedChoice, type OpenedScope } from "@/lib/studio/opened";
import { useListShown } from "@/lib/studio/list-shown";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { warmWhenLabels } from "@/lib/schedule-label";
import { BotCardPage } from "./card/BotCardPage";
import { buildTree, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import { useMapActivity } from "@/lib/studio/use-map-activity";
import { useStudio } from "@/lib/studio/use-studio";
import { useServerGrants } from "@/lib/use-permission";
import { api } from "@/state/api";
import type { Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { personId, useTeamPeople } from "@/state/team-people";
import { nodeId, parseNodeId, type StudioView } from "../../../shared/studio";
import { LoadFailed, Loading } from "../LoadFailed";
import { openBotSettings } from "../bot-panel/panel-link";
import { useOpenTreeBot } from "../SidebarGroups";
import { useActivityExtras } from "./ActivityExtras";
import type { BotShow } from "./BotNode";
import { BotWatch } from "./BotWatch";
import { useStudioTalk } from "./StudioComposer";
import { StudioList } from "./StudioList";
import { StudioTopBar } from "./StudioTopBar"; import { useWorkViews, WorkViews } from "./StudioViews";
import { useHistoryView } from "./history-view";
import { useStudioMoves } from "./StudioMoves";
import { StudioTreeView } from "./StudioTreeView";
import { UndoNotice } from "./UndoNotice";
import { useBotAsk } from "./BotAsk";
import { clearOfNotice } from "./ChangeMark";
import { useChangeMarks } from "./use-change-marks";
import { useNodeActions, type PeopleActions } from "./UnitMenu";
import { NodeInside } from "./open/NodeInside";
import { createStudioConfig, goToConfig, useConfigLayers, useUnsavedGuard, type StudioConfig } from "./open/studio-config";
import { useConfigAsk } from "./use-config-ask";
import { useEscapeLayers } from "./use-escape-layers";
import { usePickMany } from "./use-pick-many";
import { useStudioFocus } from "./use-studio-focus";
import { takeAskedNode, useAskedNode } from "@/lib/studio/asked";
import type { StudioTarget } from "./use-tree-keys";

const OPENS_WITH: StudioLook = "structure";
const NOBODY: readonly { id: string; name: string }[] = [];
const SAVE_MS = 300;

/** Whose choices of the map to keep; undefined until known, null when it cannot be known, and then nothing is kept. */
function useScope(): OpenedScope | null | undefined {
  const identity = useIdentity(), [environment, setEnvironment] = useState<string | null>();
  useEffect(() => {
    let here = true;
    void api("/.well-known/dmzbot/environment", { signal: AbortSignal.timeout(5_000) })
      .then(({ environmentId }) => (typeof environmentId === "string" ? environmentId : null), () => null)
      .then((id) => { if (here) setEnvironment(id); });
    return () => { here = false; };
  }, []);
  const person = identity.status === "server" ? identity.me.person.id : identity.failed ? null : undefined;
  return useMemo(() => (environment === null || person === null ? null : environment === undefined || person === undefined ? undefined : { environment, person }), [environment, person]);
}

const NOTHING: OpenedChoice = new Map();

/** The bots whose items the map draws or an open node shows, the same set while they are the same. */
function useOpenBots(choice: OpenedChoice | undefined, nodes: ReadonlyMap<string, unknown>): ReadonlySet<string> | undefined {
  const ids = choice && JSON.stringify([...new Set([...openBots(choice), ...nodes.keys()])].sort());
  return useMemo(() => (ids === undefined ? undefined : new Set(JSON.parse(ids) as string[])), [ids]);
}

/** The bot at a place of the tree, or the one that has it. */
function botAt(tree: StudioTree, key: string | null): string | undefined {
  for (let node = key === null ? undefined : tree.nodes.get(key); node; node = node.parent === null ? undefined : tree.nodes.get(node.parent)) if (node.kind === "bot") return node.id;
  return undefined;
}

/** The organisation, and what its bots are doing. `shown`: the map is on the screen, not under the conversation. */
export function StudioPage({ shown, chatOpen }: { shown: boolean; chatOpen: boolean }) {
  useEffect(warmWhenLabels, []);
  const scope = useScope(), kept = useMemo(() => (scope === undefined ? undefined : scope ? loadOpened(scope) : NOTHING), [scope]);
  const [chosen, setChosen] = useState<{ of: typeof scope; choice: OpenedChoice }>();
  const choice = chosen?.of === scope && chosen ? chosen.choice : kept;
  const choose = (next: OpenedChoice) => { setChosen({ of: scope, choice: next }); if (scope) saveOpened(scope, next); };
  const [config] = useState(createStudioConfig), nodes = useSyncExternalStore(config.nodes.subscribe, config.nodes.all);
  const studio = useStudio(useOpenBots(choice, nodes));
  const { view, status, reload, hold } = studio;
  if (!view) return <div role="region" aria-label={t("studio.map")} className="flex size-full items-center justify-center bg-app p-6">
    {status === "failed" ? <LoadFailed text={t("studio.failed")} onRetry={reload} className="max-w-sm" /> : <Loading data-studio-loading="" />}
  </div>;
  return <div role={chatOpen ? "region" : "main"} aria-label={t("studio.map")} data-studio-page className="flex size-full flex-col bg-app text-ink">
    {status === "stale" && <LoadFailed text={t("studio.stale")} onRetry={reload} className="border-b border-hairline px-4 py-2 max-md:ps-14" />}
    {!view.nodes.some(({ kind }) => kind === "bot") && <NoBots />}
    <div className="min-h-0 flex-1">
      {scope === undefined || !choice ? <div className="flex size-full items-center justify-center"><Loading data-studio-loading="" /></div>
        : <StudioMap key={scope ? JSON.stringify([scope.environment, scope.person]) : ""} view={view} scope={scope} choice={choice} choose={choose} shown={shown} chatOpen={chatOpen} onRetry={reload} hold={hold} config={config} stale={status === "stale"} />}
    </div>
  </div>;
}

function NoBots() {
  const dispatch = useStoreDispatch(), create = useServerGrants("bots.create");
  return <div data-studio-no-bots className="flex flex-wrap items-center justify-center gap-3 border-b border-hairline px-4 py-3 text-[13px] text-ink-secondary max-md:ps-14">
    {t("app.loading.noBots")}
    {create && <button type="button" className="ui-button ui-button-primary ui-button-sm" onClick={() => dispatch({ type: "newBot" })}>{t("sidebar.newBot")}</button>}
  </div>;
}

function StudioMap({ view, scope, choice, choose, shown, chatOpen, onRetry, hold, config, stale }: { view: StudioView; scope: OpenedScope | null; choice: OpenedChoice; choose: (next: OpenedChoice) => void; shown: boolean; chatOpen: boolean; onRetry: () => void; hold: () => () => void; config: StudioConfig; stale: boolean }) {
  const dispatch = useStoreDispatch(), advanced = useAdvancedMode(), me = useViewerEmail(), person = me === undefined ? undefined : nodeId("person", me);
  const { bots, selectedId, connected } = useStoreSelector((state) => ({ bots: state.bots, selectedId: state.selectedId, connected: state.connected }), sameFields);
  const mapOver = useStoreSelector((state) => state.mapOver);
  const openTreeBot = useOpenTreeBot(), activity = useMapActivity(shown);
  const [kept] = useState(() => scope && loadArea(scope));
  const [camera] = useState(() => createCamera({ x: 0, y: 0, scale: kept?.scale ?? 1 }));
  const [detail] = useState(() => createDetail(camera));
  const [goTo, setGoTo] = useState<StudioTarget | undefined>(() => (kept ? undefined : { all: true }));
  const [listed, setListed] = useListShown(), onPhone = useMediaQuery(PHONE_LAYOUT);
  const [look, setLook] = useState(OPENS_WITH);
  const tree = useMemo(() => buildTree(view), [view]), work = useMemo(() => handedNow(activity), [activity]);
  const { focus, selected, chosen, point, select, toggle, preview, selection } = useStudioFocus(tree), works = useWorkViews({ shown, tree, look, bots, selected });
  const history = useHistoryView(tree, selected);
  // For what opens on the map: the history and the work views stand in its place.
  const toMap = () => { history.toggle.set(false); setLook((now) => (isWorkLook(now) ? OPENS_WITH : now)); };
  useEffect(() => {
    const places = chatOpen ? tree.places.get(nodeId("bot", selectedId)) : undefined;
    if (places?.length && !places.some((key) => key === selected)) select(places[0]!);
    // Only another conversation moves it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatOpen, selectedId]);

  const askedNode = useAskedNode();
  useEffect(() => {
    const key = askedNode === null ? undefined : tree.places.get(askedNode)?.[0];
    if (key === undefined) return;
    takeAskedNode();
    select(key);
    setGoTo({ key });
  }, [askedNode, tree, select]);

  // Back to where the person left the map, unless nothing of it is there any more.
  const mapSeen = useRef(false);
  useLayoutEffect(() => {
    const size = camera.size();
    if (listed || mapSeen.current) return;
    mapSeen.current = true;
    if (!kept || !size) return;
    const whole = tree, showing = { detail: createDetail(camera).get(), look: OPENS_WITH, advanced };
    const { boxes } = layoutTree(treeAt(whole, showing), openedAt(whole, { ...showing, choice, person }), sizeAt(showing.detail));
    if (showsAny(boxes.values(), kept, size)) camera.set(viewOf(kept, size));
    else setGoTo({ all: true });
    // Once, the first time the map shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed]);

  useEffect(() => {
    if (!scope) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => { timer = undefined; const area = areaOf(camera); if (area) saveArea(scope, area); };
    const leave = camera.subscribe(() => { timer ??= setTimeout(save, SAVE_MS); });
    return () => { leave(); if (timer !== undefined) { clearTimeout(timer); save(); } };
  }, [camera, scope]);

  // What was asked of one is not for the other; a map not seen yet opens whole, or where it was left.
  const show = (list: boolean) => { point(null); setGoTo(list || mapSeen.current || kept ? undefined : { all: true }); setListed(list); };

  const onGroup = useCallback((unit: string, block: GroupRequest["block"]) => dispatch(openGroup(unit, block)), [dispatch]);
  // Its node is on the map: neither the history nor the list has room for one that opens.
  const openUnit = useCallback((id: string) => { toMap(); if (listed && !onPhone) show(false); config.nodes.open(id, "unit"); }, [config, history.toggle, listed, onPhone, show]);
  const moves = useStudioMoves({ view, hold, onGroup, onResource: openUnit });
  const changes = useChangeMarks(view), { newest, dismiss } = changes;
  const botAsk = useBotAsk({ waiting: Boolean(moves.question), botName: (threadId) => bots.find((bot) => bot.threadId === threadId || bot.tasks?.some((task) => task.threadId === threadId))?.name });
  // A new mark starts the ten seconds again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const onSeen = useCallback(() => dismiss(), [dismiss, newest]);
  const see = (id: string) => {
    const key = id === view.root ? tree.root : tree.places.get(id)?.[0];
    if (key === undefined) return;
    toMap();
    select(key);
    setGoTo({ key });
    // Once the map has landed: an open card there shows whole, out from under the notice.
    window.clearTimeout(landing.current);
    landing.current = window.setTimeout(() => { if (page.current) clearOfNotice(page.current, camera, key); }, MOVE_MS * 2);
  };
  const landing = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(landing.current), []);
  const [happenings] = useState(createHappenings);
  useEffect(() => { happenings.connected(connected); }, [happenings, connected]);
  const [states, setStates] = useState<ReadonlyMap<string, BotState>>(new Map());
  const onState = useCallback((id: string, state: BotState) => setStates((held) => (held.get(id) === state ? held : new Map(held).set(id, state))), []);

  const watched = useMemo(() => {
    const byId = new Map(bots.map((bot) => [bot.id, bot]));
    return view.nodes.flatMap((node) => {
      const bot = node.kind === "bot" ? byId.get(parseNodeId(node.id)?.id ?? "") : undefined;
      return bot ? [{ node: node.id, bot, held: heldOf(node.state) }] : [];
    });
  }, [view, bots]);
  const drawn = useRef(new Map<string, { bot: Bot; state: BotState; show: BotShow }>());
  const shows = useMemo(() => {
    const next: typeof drawn.current = new Map();
    for (const { node, bot, held: stopped } of watched) {
      const state = states.get(bot.id) ?? (stopped ?? "ready"), held = drawn.current.get(node);
      next.set(node, held?.bot === bot && held.state === state ? held : { bot, state, show: { bot, state, line: newestReply(bot)?.text } });
    }
    drawn.current = next;
    return new Map([...next].map(([node, { show }]) => [node, show]));
  }, [watched, states]);

  const talk = useStudioTalk({ who: scope?.person ?? "", shown, chatOpen, tree, chosen, onTake: (id) => chosen.filter((key) => tree.nodes.get(key)!.id === id).forEach(toggle), list: bots, bots: shows, above: moves.question, onOpen: openTreeBot, onSent: (id) => dispatch({ type: "select", id }) });
  const picking = usePickMany(toggle);
  const layers = useConfigLayers(config);
  useUnsavedGuard(config.drafts);
  // With a conversation open the selection is its bot, and Escape is the conversation's.
  useEscapeLayers(shown ? { bar: talk.close, ...layers, preview, selection: chatOpen ? undefined : selection } : {});

  const extras = useActivityExtras({ shown, look: listed ? OPENS_WITH : look, near: useSyncExternalStore(detail.subscribe, () => detail.get() === 4), bots: talk.bots, list: bots, activity });
  const team = useTeamPeople()?.people;
  const people = useMemo((): PeopleActions => {
    const from = new Set(view.nodes.filter(({ can }) => can.some(({ op, allowed }) => op === "new_person" && allowed)).map(({ id }) => id));
    return {
      invites: (id) => from.has(id),
      personOf: (email) => {
        const one = team?.find((each) => each.email.toLowerCase() === email.toLowerCase()), key = one && tree.places.get(nodeId("person", personId(one)))?.[0];
        return key === undefined ? undefined : () => { select(key); setGoTo({ key }); };
      },
    };
  }, [view, tree, team, select]);
  const { actionsOf, dialogs } = useNodeActions(extras.dressed, extras.manageLinks, moves.activating, people, openUnit);

  const configure = ({ id }: { id: string }) => openBotSettings(dispatch, "overview", { botId: parseNodeId(id)!.id });

  useConfigAsk({ view, places: tree.places, reload: onRetry, take: (bot, target) => {
    // Its words are for the map: the list has no room for a node that opens either.
    toMap();
    if (listed && !onPhone) show(false);
    select(tree.places.get(bot)![0]!);
    goToConfig(config, bot, target);
  } });
  const renderOpen = useCallback((place: OpenPlace) => <NodeInside place={place} view={view} config={config} hold={hold} stale={stale} reload={onRetry} chatOpen={chatOpen && place.bot === nodeId("bot", selectedId)} />,
    [view, config, hold, stale, onRetry, chatOpen, selectedId]);
  const inFocus = botAt(tree, selected) ?? [...config.nodes.all().keys()].at(-1), settingsOf = bots.find(({ id }) => nodeId("bot", id) === inFocus);

  const page = useRef<HTMLDivElement>(null), wasOpen = useRef(chatOpen);
  const itemOf = (botId: string) => {
    const place = `/${nodeId("bot", botId)}`;
    return [...page.current!.querySelectorAll<HTMLElement>("[role=treeitem], [data-studio-row]")].find(({ dataset }) => dataset.key?.endsWith(place));
  };

  // A conversation that opens narrows the map: its bot stays in what is left.
  useLayoutEffect(() => {
    const item = chatOpen && shown ? itemOf(selectedId) : undefined, room = item?.closest("[data-studio-canvas]")?.getBoundingClientRect();
    if (!item || !room?.width) return;
    camera.resize(room);
    const now = camera.get(), { left, top, width, height } = item.getBoundingClientRect(), { scale } = now;
    const next = brought(now, { x: (left - room.left - now.x) / scale, y: (top - room.top - now.y) / scale, width: width / scale, height: height / scale }, room);
    if (next !== now) camera.set(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatOpen, shown, selectedId]);

  // One that closes leaves the keyboard on its bot.
  useEffect(() => {
    const closed = wasOpen.current && !chatOpen;
    wasOpen.current = chatOpen;
    if (!closed || (document.activeElement && document.activeElement !== document.body)) return;
    (itemOf(selectedId) ?? page.current!.querySelector<HTMLElement>("[role=treeitem][tabindex='0'], button[data-studio-row]"))?.focus({ preventScroll: true });
  }, [chatOpen, selectedId]);

  const open = ({ kind: drawn, id }: TreeNode) => {
    // An event channel opens as a channel does.
    const kind = drawn === "event-channel" ? "channel" : drawn;
    if (kind === "bot") openTreeBot(parseNodeId(id)?.id ?? "");
    else if (kind === "channel" || kind === "person") {
      // The list has no nodes: a wide screen goes to the map, where it opens, and the map goes to it however far out it was.
      if (listed && !onPhone) { show(false); goToConfig(config, id, { open: kind }); }
      else config.nodes.open(id, kind);
    }
  };
  return <div ref={page} className="flex size-full flex-col">
    {watched.map(({ bot, held }) => {
      const handed = handedTo(activity, bot.id, bots);
      return <BotWatch key={bot.id} bot={bot} held={held} handed={handed.length ? handed : NOBODY} open={chatOpen && selectedId === bot.id} happenings={happenings} onState={onState} />;
    })}
    <div className="shrink-0 border-b border-hairline max-md:ps-12"><StudioTopBar listed={listed} onListed={show} history={history.toggle} tree={tree} look={look} onLook={setLook} advanced={advanced} focus={focus} bots={shows} links={view.links} work={work} choice={choice} onChoice={choose} onSelect={select} onGo={setGoTo} workLooks={works.looks} settingsOf={settingsOf} withheld={view.nodes.some(({ id, items }) => id === inFocus && items === "withheld")} onSetting={(botId, target) => { toMap(); if (listed && !onPhone) show(false); goToConfig(config, nodeId("bot", botId), target); }}>{extras.controls}</StudioTopBar></div>
    <div className="relative flex min-h-0 flex-1">
      {/* A desktop dragged from its panel may be let go on the company: CanvasComputers looks for these two marks. */}
      <div data-team-canvas className="relative flex min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">{history.view ?? <WorkViews works={works} chatOpen={chatOpen}>{listed ? <><StudioList view={view} tree={tree} bots={talk.bots} person={person} choice={choice} onChoice={choose} chosen={chosen} goTo={goTo} activating={moves.activating} marked={changes.nodes} botAsked={botAsk.asked} moves={moves} people={people} onConfigure={onPhone ? configure : undefined} onChoose={(node) => { select(node.key); open(node); }} />{moves.over}</>
      : <div {...picking} className="size-full"><StudioTreeView view={view} camera={camera} look={look} bots={extras.dressed} screens={extras.screens} actionsOf={actionsOf} happenings={happenings} work={work} marked={changes.nodes} botAsked={botAsk.asked} focus={focus} chosen={chosen} onPoint={point} person={person} choice={choice} onChoice={choose}
        onChoose={(node) => { select(node.key); open(node); }} onSelect={({ key }, adds) => (adds ? toggle : select)(key)} onOpen={(node) => { select(node.key); open(node); }} onConfigure={configure} config={onPhone ? undefined : config} renderOpen={renderOpen} onRetry={onRetry} goTo={goTo} moves={moves} onBackgroundClick={() => { if (!talk.open) select(null); }} /></div>}
      </WorkViews>}</div>
      {botAsk.element}
      {!moves.speaking && changes.notice && <UndoNotice text={changes.notice.text} node={changes.notice.canSee ?? undefined} change={changes.notice.canUndo ? "" : undefined} stays={changes.notice.stays} sending={changes.notice.sending}
        onUndo={changes.undo} onDone={onSeen} onSee={changes.notice.canSee === null ? undefined : () => see(changes.notice!.canSee!)} />}
      {talk.element}
      </div>
      {extras.panel}
      {onPhone && <BotCardPage view={view} config={config} render={renderOpen} shown={shown} onLeft={() => { if (mapOver) dispatch({ type: "showChat" }); }} />}
    </div>
    {dialogs}
  </div>;
}
