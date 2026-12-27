import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { STUDIO_ROOT, type StudioItem, type StudioNode, type StudioView } from "../../../shared/studio";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { Gesture } from "@/lib/ipe-motion/types";
import { areasOf, touches } from "@/lib/studio/areas";
import { inProgress, stateWord } from "@/lib/studio/bot-state";
import type { Camera } from "@/lib/studio/camera";
import { carried, createDetail, openedAt, sizeAt, treeAt, type Detail, type StudioLook } from "@/lib/studio/detail";
import { focusOf, wayTo } from "@/lib/studio/focus";
import { around, layoutTree, type Box, type StudioLayout } from "@/lib/studio/layout";
import { drawnLinks, linksInUse, type Handed } from "@/lib/studio/lines";
import { shownBalloons, type Happening, type Happenings } from "@/lib/studio/happenings";
import { useIdleGesture, type IdleTurn } from "@/lib/studio/idle";
import type { OpenedChoice } from "@/lib/studio/opened";
import { buildTree, FAMILY, isStructure, ITEM, WITHHELD, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import { placeInTree } from "@/lib/studio/keys";
import { MAX_DRAWN } from "@/lib/studio/visible";
import { BotNode, type BotShow } from "./BotNode";
import { CompanyNode } from "./CompanyNode";
import { FamilyNode, ItemNode, WithheldNode } from "./ItemNode";
import { PersonNode } from "./PersonNode";
import { PlainNode } from "./PlainNode";
import { StudioCanvas } from "./StudioCanvas";
import { isOf, StudioLines, StudioLinks } from "./StudioLines";
import { StudioMinimap } from "./StudioMinimap";
import { UnitNode } from "./UnitNode";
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
  selected?: boolean;
  peek?: StudioTree;
}

/** One node, drawn again only when something of its own changed. */
const DrawnNode = memo(function DrawnNode({ onChoose, onRetry, state, item, from, show, balloon, gesture, bots, needing, ...placed }: Drawn) {
  const choose = () => onChoose(placed.node);
  switch (placed.node.kind) {
    case STUDIO_ROOT: return <CompanyNode {...placed} bots={bots} needing={needing} onChoose={choose} />;
    case "unit": return <UnitNode {...placed} bots={bots} needing={needing} paused={state === "paused"} onChoose={choose} />;
    case "bot": return <BotNode {...placed} show={show} balloon={balloon} gesture={gesture} paused={state === "paused"} onChoose={choose} />;
    case "person": return <PersonNode {...placed} inactive={state === "inactive"} onChoose={choose} />;
    case FAMILY: return <FamilyNode {...placed} onRetry={onRetry} />;
    case WITHHELD: return <WithheldNode {...placed} />;
    case ITEM: return item ? <ItemNode {...placed} item={item} from={from} /> : null;
    default: return <PlainNode {...placed} onChoose={choose} />;
  }
});

/** The bots in each branch, once each however many places they have. */
function botsUnder(tree: StudioTree): ReadonlyMap<string, ReadonlySet<string>> {
  const found = new Map<string, Set<string>>();
  for (const [id, keys] of tree.places) for (const key of keys) {
    if (tree.nodes.get(key)!.kind !== "bot") continue;
    for (let at: string | null = key; at !== null; at = tree.nodes.get(at)!.parent) {
      const { kind } = tree.nodes.get(at)!;
      if (kind === "unit" || at === tree.root) found.set(at, (found.get(at) ?? new Set()).add(id));
    }
  }
  return found;
}

/** The units' areas, where something of the map is drawn. */
const Areas = memo(function Areas({ tree, layout, seen }: { tree: StudioTree; layout: StudioLayout; seen: Box }) {
  const areas = useMemo(() => areasOf(tree, layout), [tree, layout]);
  return areas.filter(({ box }) => touches(box, seen)).map(({ key, box }) => <div key={key} aria-hidden data-studio-area={key}
    className="pointer-events-none absolute bg-ink/[0.04]" style={{ left: box.x, top: box.y, width: box.width, height: box.height, borderRadius: layout.boxes.get(key)!.height * 0.3 }} />);
});

/** What is under the nodes, once there are any. */
function Ground({ keys, ...lines }: Omit<Parameters<typeof StudioLines>[0], "seen"> & { keys: readonly string[] }) {
  const { tree, layout } = lines;
  const seen = useMemo(() => (keys.length ? around(keys.map((key) => layout.boxes.get(key)!)) : null), [keys, layout]);
  return seen && <><Areas tree={tree} layout={layout} seen={seen} /><StudioLines {...lines} seen={seen} /></>;
}

const NO_WORK: readonly Handed[] = [], NO_WAY: ReadonlySet<string> = new Set();
const NO_BOTS: ReadonlySet<string> = new Set();

/** The organisation as a tree on the map, with the detail the zoom allows. */
export function StudioTreeView({ view, camera, look, bots, happenings, work = NO_WORK, focus = null, selected = null, onPoint, person, choice, onChoice, onChoose, onSelect = onChoose, onOpen, onRetry, goTo, onBackgroundClick }: {
  view: StudioView;
  camera: Camera;
  look: StudioLook;
  /** By node id. A bot left out shows only what the reading says of it. */
  bots: ReadonlyMap<string, BotShow>;
  /** What just happened to the bots, for their balloons. */
  happenings: Pick<Happenings, "get" | "subscribe">;
  /** What bots are doing for one another now: the links it goes through run. */
  work?: readonly Handed[];
  /** The place looked at, and the one selected, by key (useStudioFocus). */
  focus?: string | null;
  selected?: string | null;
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
  onSelect?: (node: TreeNode) => void;
  /** Enter on a bot: its chat. */
  onOpen: (node: TreeNode) => void;
  onRetry: () => void;
  /** Where to take the map, once for each new object. */
  goTo?: StudioTarget;
  onBackgroundClick?: () => void;
}) {
  const advanced = useAdvancedMode();
  const store = useMemo(() => createDetail(camera), [camera]);
  const detail = useSyncExternalStore(store.subscribe, store.get);

  const whole = useMemo(() => buildTree(view), [view]);
  const tree = useMemo(() => treeAt(whole, { detail, look, advanced }), [whole, detail, look, advanced]);
  const opened = useMemo(() => openedAt(whole, { detail, look, advanced, choice, person }), [whole, detail, look, advanced, choice, person]);
  const layout = useMemo(() => layoutTree(tree, opened, sizeAt(detail)), [tree, opened, detail]);
  const nodes = useMemo(() => new Map<string, StudioNode>(view.nodes.map((node) => [node.id, node])), [view]);
  const items = useMemo(() => new Map(view.items.map((item) => [item.id, item])), [view]);
  const inside = useMemo(() => botsUnder(whole), [whole]);

  const latest = useRef({ choice, opened, onChoice, onChoose, onRetry });
  useLayoutEffect(() => { latest.current = { choice, opened, onChoice, onChoose, onRetry }; });
  const toggle = useCallback(({ key }: TreeNode) => {
    const now = latest.current;
    pressed.current = key;
    now.onChoice(new Map(now.choice).set(key, !now.opened.has(key)));
  }, []);
  const choose = useCallback((node: TreeNode) => latest.current.onChoose(node), []);
  const retry = useCallback(() => latest.current.onRetry(), []);
  const looked = focus === null ? undefined : whole.nodes.get(focus);
  const inUse = useMemo(() => linksInUse(whole, view.links, work), [whole, view, work]);
  const links = useMemo(() => drawnLinks(view, whole, layout.boxes, look, looked?.id ?? null, inUse), [view, whole, layout, look, looked, inUse]);
  const way = useMemo(() => (looked ? new Set(wayTo(whole, looked.key)) : NO_WAY), [whole, looked]);
  const lit = useMemo(() => {
    if (looked) {
      const all = new Set(focusOf(whole, view.links, looked.id, looked.key).lit);
      // A linked bot inside a closed unit is told by the unit.
      for (const link of links) if (isOf(link, whole, looked.id)) { all.add(link.from); all.add(link.to); }
      return all;
    }
    if (look !== "activity") return null;
    const going = [...whole.places].filter(([id]) => inProgress(bots.get(id)?.state)).flatMap(([, keys]) => keys);
    return going.length ? new Set([...going, ...links.flatMap(({ from, to }) => [from, to])].flatMap((key) => wayTo(whole, key))) : null;
  }, [whole, view, looked, links, look, bots]);
  const pointAt = (target: EventTarget) => onPoint?.((target as Element).closest<HTMLElement>("[data-studio-node]")?.dataset.key ?? null);
  const keyboard = useTreeKeys({ camera, whole, tree, opened, layout, showing: { detail, look, advanced }, person, choice, goTo, onChoice, onToggle: toggle, onSelect, onOpen, onRetry });

  const pressed = useRef<string | null>(null);
  const drawn = useRef(layout);
  // Before the frame is painted: what the person looks at, or the branch just opened, stays where it was.
  useLayoutEffect(() => {
    const before = drawn.current, held = pressed.current;
    drawn.current = layout;
    pressed.current = null;
    if (keyboard.land()) return;
    if (before === layout || !camera.size()) return;
    const { x, y, scale } = camera.get(), pivot = camera.pivot();
    const from = held === null ? undefined : before.boxes.get(held), to = held === null ? undefined : layout.boxes.get(held);
    const point = from && to ? from : { x: (pivot.x - x) / scale, y: (pivot.y - y) / scale };
    const next = from && to ? to : carried(before, layout, point);
    camera.shift({ x: (point.x - next.x) * scale, y: (point.y - next.y) * scale });
  }, [layout, camera]);

  return <div className="relative size-full" onPointerOver={(event) => { if (event.pointerType !== "touch" && !event.buttons) pointAt(event.target); }} onPointerLeave={() => onPoint?.(null)}
    onFocusCapture={(event) => { if (event.target.matches(":focus-visible")) pointAt(event.target); }}>
    <div {...keyboard.props} className="size-full"><StudioCanvas camera={camera} layout={layout} kept={keyboard.stop} onBackgroundClick={onBackgroundClick}>
    {(keys) => <>
      <Ground tree={whole} layout={layout} keys={keys} detail={detail} links={links} focus={looked?.id ?? null} lit={lit} way={way} />
      <Life camera={camera} layout={layout} tree={tree} keys={keys} detail={detail} bots={bots} happenings={happenings}>
        {(balloons, turn) => keys.map((key) => {
          const node = tree.nodes.get(key)!, item = node.kind === ITEM ? items.get(node.id) : undefined;
          const held = inside.get(key) ?? NO_BOTS;
          let needing = 0;
          for (const id of held) if (bots.get(id)?.state === "needs-you") needing++;
          return <DrawnNode key={key} node={node} box={layout.boxes.get(key)!} detail={detail} open={opened.has(key)} stop={key === keyboard.stop} {...countIn(tree, key)} state={nodes.get(node.id)?.state}
            item={item} from={item?.origin.from === undefined ? undefined : nodes.get(item.origin.from)?.name} show={bots.get(node.id)} bots={held.size} needing={needing}
            dim={lit !== null && !lit.has(key)} selected={isStructure(node.kind) ? key === selected : undefined} peek={key === focus && node.kind === "bot" && !(opened.has(key) && node.children.length) ? whole : undefined}
            balloon={balloons.get(key)} gesture={turn?.id === key ? turn.gesture : undefined} onToggle={toggle} onChoose={choose} onRetry={retry} />;
        })}
      </Life>
      <Ceiling reached={keys.length >= MAX_DRAWN} detail={detail} onReached={store.crowded} />
    </>}
  </StudioCanvas></div>
    <StudioLinks tree={whole} links={links} />
    <StudioMinimap camera={camera} tree={tree} layout={layout} />
    <FocusedState bot={keyboard.focused === null ? undefined : tree.nodes.get(keyboard.focused)} show={bots.get(tree.nodes.get(keyboard.focused ?? "")?.id ?? "")} />
  </div>;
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
