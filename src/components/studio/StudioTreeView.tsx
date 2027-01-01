import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Ban } from "lucide-react";
import { STUDIO_ROOT, type StudioItem, type StudioNode, type StudioView } from "../../../shared/studio";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { Gesture } from "@/lib/ipe-motion/types";
import { areasOf, touches } from "@/lib/studio/areas";
import { heldOf, inProgress, stateWord } from "@/lib/studio/bot-state";
import type { Camera } from "@/lib/studio/camera";
import { carried, createDetail, openedAt, treeAt, type Detail, type StudioLook } from "@/lib/studio/detail";
import { acrossOf, destinationsOf, movingOf, stepOf } from "@/lib/studio/drag";
import { focusOf, wayTo } from "@/lib/studio/focus";
import type { Box, StudioLayout } from "@/lib/studio/layout";
import { drawnLinks, drawnWork, linksInUse, type Handed } from "@/lib/studio/lines";
import { shownBalloons, type Happening, type Happenings } from "@/lib/studio/happenings";
import { useIdleGesture, type IdleTurn } from "@/lib/studio/idle";
import type { OpenedChoice } from "@/lib/studio/opened";
import { branchTo } from "@/lib/studio/search";
import { botsUnder, buildTree, FAMILY, isStructure, ITEM, WITHHELD, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import { placeInTree } from "@/lib/studio/keys";
import { familyOf } from "@/lib/studio/config/open-tree";
import { aroundScreen, MAX_DRAWN } from "@/lib/studio/visible";
import { BotNode, type BotShow } from "./BotNode";
import { nodeName } from "./families";
import type { Asked } from "./BotAsk";
import { ChangeMarks } from "./ChangeMark";
import { markedPlaces } from "@/lib/studio/marks";
import { CompanyNode } from "./CompanyNode";
import { FamilyNode, ItemNode, WithheldNode } from "./ItemNode";
import { DropMarks, Landing } from "./MoveMarks";
import { LinkGhost, LinkHandle } from "./LinkGhost";
import { linkChoices, useLinkDrag } from "./use-link-drag";
import { NodeMenu } from "./NodeMenu";
import { GiveContext, type Give } from "./open/give";
import { OpenNode, type RenderOpen } from "./open/OpenNode";
import type { StudioConfig } from "./open/studio-config";
import { useOpening, useOpenPlaces } from "./open/use-open-places";
import { PeopleNode } from "./PeopleNode";
import { PersonNode } from "./PersonNode";
import { PlainNode } from "./PlainNode";
import { useActiveLocale } from "@/lib/use-active-locale";
import { StudioCanvas } from "./StudioCanvas";
import { isOf, isWorkOf, StudioLines, StudioLinks } from "./StudioLines";
import { StudioMinimap } from "./StudioMinimap";
import { dropText, type StudioMoves } from "./StudioMoves";
import type { NodeAction } from "./UnitMenu";
import { UnitNode } from "./UnitNode";
import { litForLinking, linksFrom } from "@/lib/studio/link-drag";
import { litFor, useNodeDrag, type NodeDrag } from "./use-node-drag";
import { reasonText } from "./use-studio-changes";
import { useTreeKeys, type StudioTarget } from "./use-tree-keys";

interface Drawn {
  node: TreeNode;
  box: Box;
  detail: Detail;
  open: boolean;
  stop: boolean;
  position: number;
  count: number;
  onToggle: (node: TreeNode) => void;
  onChoose: (node: TreeNode) => void;
  onRetry: () => void;
  state?: string;
  item?: StudioItem;
  from?: string;
  show?: BotShow;
  balloon?: Happening;
  gesture?: Gesture;
  bots: number;
  needing: number;
  dim: boolean;
  screen?: boolean;
  onMenu?: (node: TreeNode, button: HTMLElement) => void;
  selected?: boolean;
  peek?: StudioTree;
  draft?: boolean;
  changed?: boolean;
}

/** One node, drawn again only when something of its own changed. */
const DrawnNode = memo(function DrawnNode({ onChoose, onRetry, state, item, from, show, balloon, gesture, bots, needing, ...placed }: Drawn) {
  useActiveLocale();
  const choose = () => onChoose(placed.node);
  switch (placed.node.kind) {
    case STUDIO_ROOT: return <CompanyNode {...placed} bots={bots} needing={needing} onChoose={choose} />;
    case "unit": return <UnitNode {...placed} bots={bots} needing={needing} held={heldOf(state)} onChoose={choose} />;
    case "bot": return <BotNode {...placed} show={show} balloon={balloon} gesture={gesture} held={heldOf(state)} onChoose={choose} />;
    case "person": return <PersonNode {...placed} state={state} onChoose={choose} />;
    case "people": return <PeopleNode {...placed} onChoose={choose} />;
    case FAMILY: return <FamilyNode {...placed} onRetry={onRetry} />;
    case WITHHELD: return <WithheldNode {...placed} />;
    case ITEM: return <ItemNode {...placed} item={item} from={from} />;
    default: return <PlainNode {...placed} onChoose={choose} />;
  }
});

/** The units' areas that come near the screen. */
const Areas = memo(function Areas({ tree, layout, seen }: { tree: StudioTree; layout: StudioLayout; seen: Box }) {
  useActiveLocale();
  const areas = useMemo(() => areasOf(tree, layout), [tree, layout]);
  return areas.filter(({ box }) => touches(box, seen)).map(({ key, box }) => <div key={key} aria-hidden data-studio-area={key}
    className="pointer-events-none absolute bg-ink/[0.04]" style={{ left: box.x, top: box.y, width: box.width, height: box.height, borderRadius: layout.boxes.get(key)!.height * 0.3 }} />);
});

/** What is under the nodes. It goes by the screen, not by the nodes on it: a line may cross it between two that are not. */
function Ground({ camera, ...lines }: Omit<Parameters<typeof StudioLines>[0], "seen"> & { camera: Camera }) {
  const { tree, layout } = lines, last = useRef<Box | null>(null);
  const seen = useSyncExternalStore(camera.subscribe, () => {
    const size = camera.size();
    return (last.current = size && aroundScreen(camera.get(), size, last.current));
  });
  return seen && <><Areas tree={tree} layout={layout} seen={seen} /><StudioLines {...lines} seen={seen} /></>;
}

const NO_WORK: readonly Handed[] = [], NO_WORK_DRAWN: ReturnType<typeof drawnWork> = { lines: [], over: new Set() }, NO_WAY: ReadonlySet<string> = new Set();
const NO_BOTS: ReadonlySet<string> = new Set(), NOTHING: readonly string[] = [];
const never = () => () => {};
const NO_ACTIONS = (): readonly NodeAction[] => [];

/** The organisation as a tree on the map, with the detail the zoom allows. */
export function StudioTreeView({ view, camera, look, bots, happenings, work = NO_WORK, focus = null, chosen = NOTHING, onPoint, person, choice, onChoice, onChoose, onSelect = onChoose, onOpen, onConfigure, onRetry, goTo, onBackgroundClick, moves, screens, actionsOf = NO_ACTIONS, config, renderOpen, marked, botAsked }: {
  /** Where a request of a bot would act. */
  botAsked?: Asked | null;
  view: StudioView;
  camera: Camera;
  look: StudioLook;
  /** By node id. A bot left out shows only what the reading says of it. */
  bots: ReadonlyMap<string, BotShow>;
  /** What just happened to the bots, for their balloons. */
  happenings: Pick<Happenings, "get" | "subscribe">;
  /** What bots are doing for one another now: the links it goes through run, and the look of activity draws it. */
  work?: readonly Handed[];
  /** The place looked at, and those selected, by key (useStudioFocus). */
  focus?: string | null;
  chosen?: readonly string[];
  /** A place the pointer or the keyboard came to, or none. */
  onPoint?: (key: string | null) => void;
  /** The node id of the person who looks, whose own bots show from the start. */
  person?: string;
  /** What the person opened and closed. An empty one follows the zoom. */
  choice: OpenedChoice;
  onChoice: (choice: OpenedChoice) => void;
  /** A click on a node. */
  onChoose: (node: TreeNode) => void;
  /** The keyboard selects a node: as a click where left out. */
  onSelect?: (node: TreeNode, adds?: boolean) => void;
  /** Enter on a bot: its chat. */
  onOpen: (node: TreeNode) => void;
  /** F2 on a bot: its card. */
  onConfigure?: (node: TreeNode) => void;
  onRetry: () => void;
  /** Where to take the map, once for each new object. */
  goTo?: StudioTarget;
  onBackgroundClick?: () => void;
  /** Left out, nothing is arranged nor moved from here (useStudioMoves). */
  moves?: StudioMoves;
  /** The bots whose computer shows on their card, by node id. */
  screens?: ReadonlySet<string>;
  /** What a node's menu has besides putting it elsewhere. */
  actionsOf?: (node: TreeNode) => readonly NodeAction[];
  /** What is open on the bots, and how to draw the inside of it. Left out, a family opens as a branch. */
  config?: StudioConfig;
  renderOpen?: RenderOpen;
  /** The ids of the nodes a bot just changed for this person. */
  marked?: ReadonlySet<string>;
}) {
  const advanced = useAdvancedMode();
  const store = useMemo(() => createDetail(camera), [camera]);
  const detail = useSyncExternalStore(store.subscribe, store.get);

  const built = useMemo(() => buildTree(view), [view]);
  const { whole, at, near, arrange, onMeasure, draftOn, grown } = useOpenPlaces({ config: renderOpen && config, view, camera, built, screens });
  const plainTree = useMemo(() => treeAt(whole, { detail, look, advanced }), [whole, detail, look, advanced]);
  const plainOpened = useMemo(() => openedAt(whole, { detail, look, advanced, choice, person }), [whole, detail, look, advanced, choice, person]);
  const { tree, opened, layout } = useMemo(() => arrange(plainTree, plainOpened, detail, near), [arrange, plainTree, plainOpened, detail, near]);
  const opening = useOpening({ camera, whole, at, grown });
  const nodes = useMemo(() => new Map<string, StudioNode>(view.nodes.map((node) => [node.id, node])), [view]);
  const items = useMemo(() => new Map(view.items.map((item) => [item.id, item])), [view]);
  const inside = useMemo(() => botsUnder(whole), [whole]);

  const latest = useRef({ choice, opened, onChoice, onChoose, onRetry, whole, at, layout });
  useLayoutEffect(() => { latest.current = { choice, opened, onChoice, onChoose, onRetry, whole, at, layout }; });
  const toggle = useCallback(({ key, id, kind, name, parent }: TreeNode) => {
    const now = latest.current, bot = parent === null ? undefined : now.whole.nodes.get(parent), what = kind === FAMILY && bot?.kind === "bot" ? familyOf(name) : undefined;
    if (config && renderOpen && what) {
      if (now.at.has(key)) opening.approach(key, now.layout);
      else config.nodes.open(bot!.id, what);
      return;
    }
    if (now.opened.has(key)) config?.nodes.close(id);
    pressed.current = key;
    now.onChoice(new Map(now.choice).set(key, !now.opened.has(key)));
  }, [config, renderOpen, opening]);
  const choose = useCallback((node: TreeNode) => latest.current.onChoose(node), []);
  const retry = useCallback(() => latest.current.onRetry(), []);
  const looked = focus === null ? undefined : whole.nodes.get(focus);
  const inUse = useMemo(() => linksInUse(whole, view.links, work), [whole, view, work]);
  const links = useMemo(() => drawnLinks(view, whole, layout.boxes, look, looked?.id ?? null, inUse), [view, whole, layout, look, looked, inUse]);
  // Elsewhere a line is only permission.
  const { lines: working, over } = useMemo(() => (look === "activity" ? drawnWork(whole, layout.boxes, work, links) : NO_WORK_DRAWN), [whole, layout, look, work, links]);
  const way = useMemo(() => (looked ? new Set(wayTo(whole, looked.key)) : NO_WAY), [whole, looked]);
  const lit = useMemo(() => {
    if (looked) {
      const all = new Set(focusOf(whole, view.links, looked.id, looked.key).lit);
      // A linked bot inside a closed unit is told by the unit.
      for (const link of links) if (isOf(link, whole, looked.id)) { all.add(link.from); all.add(link.to); }
      for (const one of working) if (isWorkOf(one, whole, looked.id)) { all.add(one.from); all.add(one.to); }
      return all;
    }
    if (look !== "activity") return null;
    const going = [...whole.places].filter(([id]) => inProgress(bots.get(id)?.state)).flatMap(([, keys]) => keys);
    return going.length || working.length ? new Set([...going, ...[...links, ...working].flatMap(({ from, to }) => [from, to])].flatMap((key) => wayTo(whole, key))) : null;
  }, [whole, view, looked, links, working, look, bots]);
  const pointAt = (target: EventTarget) => onPoint?.((target as Element).closest("[data-studio-open]") ? null : (target as Element).closest<HTMLElement>("[data-studio-node]")?.dataset.key ?? null);
  const keyboard = useTreeKeys({ camera, whole, tree, opened, layout, showing: { detail, look, advanced, screens }, person, choice, goTo, arrange, onChoice, onToggle: toggle, onSelect, onOpen, onConfigure, onRetry });

  const { drag, ghost, props: dragging } = useNodeDrag({ camera, view, tree: whole, layout, moves });
  const askedAt = useMemo(() => markedPlaces(whole, (key) => layout.boxes.has(key), botAsked?.nodes ?? NO_BOTS), [whole, layout, botAsked]);
  // Where a request is drawn, what changed is not: the two words would lie on one another. The notice still says it.
  const changed = useMemo(() => new Map([...markedPlaces(whole, (key) => layout.boxes.has(key), marked ?? NO_BOTS)].filter(([key]) => !askedAt.has(key))), [whole, layout, marked, askedAt]);
  /** The nodes that keep a line free for a mark's word, what changed or what a bot asks alike. */
  const worded = useMemo(() => new Set([...changed.keys(), ...askedAt.keys()]), [changed, askedAt]);
  const movable = useMemo<ReadonlySet<string>>(() => new Set(moves ? [...layout.boxes.keys()].filter((key) => movingOf(view, whole, key)) : []), [moves === undefined, layout, view, whole]);
  /** An entry channel has no other action: who may link it has the menu for that. */
  const pulls = (id: string) => moves !== undefined && linksFrom(view, id);
  const hasMenu = (key: string) => movable.has(key) || actionsOf(whole.nodes.get(key)!).length > 0 || (whole.nodes.get(key)!.kind === "event-channel" && pulls(whole.nodes.get(key)!.id));
  const { pull, start } = useLinkDrag({ camera, tree: whole, layout, moves });
  const spread = useMemo(() => (pull ? litForLinking(whole, pull.from, pull.targets) : drag ? litFor(whole, drag.moving) : undefined), [whole, pull?.from, pull?.targets, drag?.moving]);
  const linkable = (key: string) => pulls(whole.nodes.get(key)!.id) && hasMenu(key);
  const [menu, setMenu] = useState<{ key: string; at: { left: number; top: number } } | null>(null);
  const openMenu = useCallback(({ key }: TreeNode, button: HTMLElement) => { const { left, bottom } = button.getBoundingClientRect(); setMenu({ key, at: { left, top: bottom + 4 } }); }, []);
  const give = useMemo<Give | null>(() => moves ? {
    keyOf: (item) => whole.places.get(item)?.find((key) => movingOf(view, whole, key)?.tool),
    open: (key, button) => openMenu(whole.nodes.get(key)!, button),
  } : null, [moves === undefined, view, whole, openMenu]);
  const onContextMenu = (event: MouseEvent) => {
    const item = (event.target as Element).closest<HTMLElement>("[data-studio-node]"), key = item?.dataset.key;
    if (key === undefined || !hasMenu(key) || (event.target as Element).closest("[data-studio-open]")) return;
    event.preventDefault();
    // The keyboard's has no place of its own on every system.
    const { left, bottom } = item!.getBoundingClientRect();
    setMenu({ key, at: event.clientX || event.clientY ? { left: event.clientX, top: event.clientY } : { left, top: bottom } });
  };
  const shownLit = spread === undefined ? lit : spread;

  const openTo = (key: string) => {
    const now = latest.current, closed = branchTo(now.whole, key).filter((one) => !now.opened.has(one));
    if (closed.length) now.onChoice(new Map([...now.choice, ...closed.map((one) => [one, true] as const)]));
  };
  const asks = config?.asks, asked = useSyncExternalStore(asks?.subscribe ?? never, () => asks?.now() ?? null);
  // A link to what is open already: the map may be anywhere.
  useLayoutEffect(() => {
    const now = latest.current, key = asked && [...now.at].find(([, { bot }]) => bot === asked.bot)?.[0];
    if (!key) return;
    keyboard.giveUp();
    opening.approach(key, now.layout);
    openTo(key);
  }, [asked, opening]);

  const pressed = useRef<string | null>(null), own = useRef<HTMLDivElement>(null);
  const drawn = useRef(layout);
  // Before the frame is painted: what the person looks at, or the branch just opened, stays where it was.
  useLayoutEffect(() => {
    const before = drawn.current, { came, changed } = opening.opened(at), held = changed ?? pressed.current ?? opening.grew();
    drawn.current = layout;
    pressed.current = null;
    if (came !== null) {
      keyboard.giveUp();
      const active = document.activeElement, open = active?.closest("[data-studio-open]");
      openTo(came);
      // Whoever followed a link is in it already.
      if (open?.closest<HTMLElement>("[data-key]")?.dataset.key !== came && (!active || active === document.body || own.current!.contains(active) || active.closest("[role=menu]"))) keyboard.take(came);
    }
    if (keyboard.land()) { opening.stop(); return; }
    if (before === layout || !camera.size()) return;
    const { x, y, scale } = camera.get(), pivot = camera.pivot();
    let drift = held === null ? null : opening.drift(held, before, layout);
    if (!drift) {
      const point = { x: (pivot.x - x) / scale, y: (pivot.y - y) / scale }, next = carried(before, layout, point);
      drift = { x: point.x - next.x, y: point.y - next.y };
    }
    camera.shift({ x: drift.x * scale, y: drift.y * scale });
    opening.aim(layout);
  }, [layout, camera]);

  return <div ref={own} className="relative size-full" onPointerDownCapture={opening.stop} onWheelCapture={opening.stop} onKeyDownCapture={opening.stop} onPointerOver={(event) => { if (event.pointerType !== "touch" && !event.buttons && !(event.target as Element).closest("[data-studio-linker]")) pointAt(event.target); }} onPointerLeave={() => onPoint?.(null)}
    onFocusCapture={(event) => { if (event.target.matches(":focus-visible")) pointAt(event.target); }}>
    <GiveContext.Provider value={give}><div {...keyboard.props} className="size-full"><div {...dragging} onContextMenu={onContextMenu} className={cn("size-full", drag && "cursor-grabbing [&_*]:cursor-grabbing!")}><StudioCanvas camera={camera} layout={layout} kept={keyboard.stop} onBackgroundClick={onBackgroundClick}>
    {(keys) => <>
      <Ground tree={whole} shown={tree} layout={layout} camera={camera} detail={detail} links={links} work={working} over={over} focus={looked?.id ?? null} lit={lit} way={way} />
      <Life camera={camera} layout={layout} tree={tree} keys={keys} detail={detail} bots={bots} happenings={happenings}>
        {(balloons, turn) => keys.map((key) => {
          const node = tree.nodes.get(key)!, item = node.kind === ITEM ? items.get(node.id) : undefined;
          const place = at.get(key), draft = draftOn(node, tree, opened);
          if (place && near) return <OpenNode key={`${key} ${place.what}`} place={place} title={nodeName(whole, whole.nodes.get(key)!)} camera={camera} config={config!} render={renderOpen!} onMeasure={onMeasure} node={node} box={layout.boxes.get(key)!} stop={key === keyboard.stop} {...countIn(tree, key)} changed={drag ? undefined : changed.get(key)} />;
          const held = inside.get(key) ?? NO_BOTS;
          let needing = 0;
          for (const id of held) if (bots.get(id)?.state === "needs-you") needing++;
          return <DrawnNode key={key} node={place && node.kind === FAMILY ? whole.nodes.get(key)! : node} draft={draft || undefined} changed={!drag && worded.has(key) || undefined} box={layout.boxes.get(key)!} detail={detail} open={opened.has(key)} stop={key === keyboard.stop} {...countIn(tree, key)} state={nodes.get(node.id)?.state}
            item={item} from={item?.origin.from === undefined ? undefined : nodes.get(item.origin.from)?.name} show={bots.get(node.id)} bots={held.size} needing={needing}
            dim={(shownLit !== null && !shownLit.has(key) && (drag !== null || pull !== null || !chosen.includes(key))) || drag?.moving.key === key} onMenu={hasMenu(key) ? openMenu : undefined} screen={detail === 4 && screens?.has(node.id)} selected={isStructure(node.kind) ? chosen.includes(key) : undefined} peek={key === focus && (chosen.length < 2 || !chosen.includes(key)) && node.kind === "bot" && !(opened.has(key) && node.children.length) ? whole : undefined}
            balloon={balloons.get(key)} gesture={turn?.id === key ? turn.gesture : undefined} onToggle={toggle} onChoose={choose} onRetry={retry} />;
        })}
      </Life>
      {/* While something is carried the outline waits. */}
      {!drag && marked && marked.size > 0 && <ChangeMarks tree={whole} layout={layout} detail={detail} nodes={marked} taken={askedAt} open={near ? at : undefined} />}
      {!drag && botAsked && <ChangeMarks tree={whole} layout={layout} detail={detail} nodes={botAsked.nodes} ask={botAsked.waiting ? "waiting" : "preview"} />}
      {drag?.drop && <DropMarks tree={whole} layout={layout} detail={detail} moving={drag.moving} drop={drag.drop} />}
      {!pull && !drag && focus !== null && layout.boxes.has(focus) && linkable(focus) && <LinkHandle box={layout.boxes.get(focus)!} detail={detail} onPointerDown={(event) => start(event, focus)} />}
      <LinkGhost tree={whole} layout={layout} detail={detail} pull={pull} linking={moves?.linking ?? null} />
      {moves?.landing && <Landing tree={whole} layout={layout} camera={camera} detail={detail} {...moves.landing} />}
      <Ceiling reached={keys.length >= MAX_DRAWN} detail={detail} onReached={store.crowded} />
    </>}
  </StudioCanvas></div></div></GiveContext.Provider>
    {drag && <DragGhost element={ghost} tree={whole} drag={drag} />}
    {menu && <OpenMenu key={menu.key} tree={whole} view={view} menu={menu} actionsOf={actionsOf} onDrop={moves?.onDrop} moves={moves} onClose={() => setMenu(null)} />}
    {moves?.over}
    <StudioLinks tree={whole} links={links} />
    <StudioMinimap camera={camera} tree={tree} layout={layout} open={near ? at : undefined} />
    <FocusedState bot={keyboard.focused === null ? undefined : tree.nodes.get(keyboard.focused)} show={bots.get(tree.nodes.get(keyboard.focused ?? "")?.id ?? "")} />
  </div>;
}

/** What is being taken, under the pointer, and what letting go would do. */
function DragGhost({ element, tree, drag: { moving, drop } }: { element: RefObject<HTMLDivElement | null>; tree: StudioTree; drag: NodeDrag }) {
  const text = dropText(drop, (unit) => tree.nodes.get(tree.places.get(unit)![0]!)!.name), refused = drop?.kind === "move" && !drop.allowed;
  return <div ref={element} aria-hidden data-studio-ghost className="pointer-events-none absolute z-20" style={{ left: 0, top: 0 }}>
    <div className="ms-3 mt-3 max-w-[260px] rounded-xl border border-hairline bg-menu px-3 py-2 text-[13px] leading-[18px] text-ink shadow-lg">
      <p className="truncate font-medium"><bdi>{tree.nodes.get(moving.key)!.name}</bdi></p>
      {text && <p className="text-ink-secondary">{text}</p>}
      {refused && <p className="flex items-center gap-1.5 text-[12px] leading-4 text-ink"><Ban size={12} aria-hidden className="shrink-0 text-warning" />{reasonText(drop.reason)}</p>}
    </div>
  </div>;
}

function OpenMenu({ tree, view, menu: { key, at }, actionsOf, onDrop, moves, onClose }: { tree: StudioTree; view: StudioView; menu: { key: string; at: { left: number; top: number } }; actionsOf: (node: TreeNode) => readonly NodeAction[]; onDrop?: StudioMoves["onDrop"]; moves?: StudioMoves; onClose: () => void }) {
  const node = tree.nodes.get(key), moving = node && onDrop && movingOf(view, tree, key);
  const actions = node ? actionsOf(node) : [], name = node?.name || t("studio.organization");
  const links = node && moves && linksFrom(view, node.id) ? () => linkChoices(tree, moves, node.id) : undefined;
  if (!moving) return (actions.length > 0 || links) && <NodeMenu at={at} name={name} actions={actions} links={links} across={null} destinations={[]} onDrop={() => {}} onClose={onClose} />;
  const none = moving.tool ? t("studio.release.all") : t("studio.noUnit");
  return <NodeMenu at={at} name={name} listTitle={moving.tool ? t("studio.release.menu") : undefined} actions={actions} links={links} up={moving.arranges ? stepOf(tree, moving, -1) : undefined} down={moving.arranges ? stepOf(tree, moving, 1) : undefined} across={acrossOf(tree, moving)}
    destinations={destinationsOf(tree, moving).map(({ key: to, drop }) => { const unit = tree.nodes.get(to)!; return { name: to === tree.root ? none : unit.name, level: to === tree.root ? 1 : unit.level - 1, drop }; })}
    onDrop={(drop) => onDrop(moving.id, drop)} onClose={onClose} />;
}

function countIn(tree: StudioTree, key: string): { position: number; count: number } {
  const { position, count } = placeInTree(tree, key);
  return { position, count };
}

/** Reads out a change of state of the bot in focus, and of no other. */
function FocusedState({ bot, show }: { bot?: TreeNode; show?: BotShow }) {
  const [known, setKnown] = useState<{ key?: string; word?: string; said: string }>({ said: "" });
  const word = show && stateWord(show.state);
  if (known.key !== bot?.key) setKnown({ key: bot?.key, word, said: "" });
  else if (known.word !== word) setKnown({ key: bot?.key, word, said: bot && word ? `${bot.name}, ${word}` : "" });
  return <span aria-live="polite" className="sr-only">{known.said}</span>;
}

const NO_BALLOONS: ReadonlyMap<string, Happening> = new Map();

/** What moves on the map by itself: the balloons, and now and then a gesture of a bot with nothing to do. Both only from
 * level 3, and only for the bots on the screen, not for those drawn past its edge. */
function Life({ camera, layout, tree, keys, detail, bots, happenings, children }: {
  camera: Camera;
  layout: StudioLayout;
  tree: StudioTree;
  keys: readonly string[];
  detail: Detail;
  bots: ReadonlyMap<string, BotShow>;
  happenings: Pick<Happenings, "get" | "subscribe">;
  children: (balloons: ReadonlyMap<string, Happening>, turn: IdleTurn | null) => ReactNode;
}) {
  // One text for the whole set, so that a move that brings no bot in or out draws nothing.
  const onScreen = useSyncExternalStore(camera.subscribe, () => {
    const size = camera.size();
    if (detail < 3 || !size) return "";
    const { x, y, scale } = camera.get(), screen = { x: -x / scale, y: -y / scale, width: size.width / scale, height: size.height / scale };
    return keys.flatMap((key, at) => (tree.nodes.get(key)!.kind === "bot" && touches(layout.boxes.get(key)!, screen) ? [at] : [])).join();
  });
  const seen = useMemo(() => (onScreen ? onScreen.split(",").map((at) => keys[Number(at)]!) : []), [onScreen, keys]);
  const all = useSyncExternalStore(happenings.subscribe, happenings.get);
  const balloons = useMemo(() => {
    if (!all.length || !seen.length) return NO_BALLOONS;
    // A bot drawn in two places has its balloon in one.
    const places = new Map<string, string>();
    for (const key of seen) {
      const id = bots.get(tree.nodes.get(key)!.id)?.bot?.id;
      if (id !== undefined && !places.has(id)) places.set(id, key);
    }
    return new Map(shownBalloons(all, new Set(places.keys())).map((one) => [places.get(one.botId)!, one]));
  }, [all, seen, bots, tree]);
  const turn = useIdleGesture(useMemo(() => seen.filter((key) => bots.get(tree.nodes.get(key)!.id)?.state === "ready"), [seen, bots, tree]));
  return children(balloons, turn);
}

/** With as many nodes as may be drawn at once, each shows less. */
function Ceiling({ reached, detail, onReached }: { reached: boolean; detail: Detail; onReached: () => void }) {
  useLayoutEffect(() => { if (reached) onReached(); }, [reached, detail, onReached]);
  return null;
}
