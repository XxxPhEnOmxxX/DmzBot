import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { STUDIO_ROOT, type StudioItem, type StudioNode, type StudioView } from "../../../shared/studio";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { Camera } from "@/lib/studio/camera";
import { carried, createDetail, openedAt, sizeAt, treeAt, type Detail, type StudioLook } from "@/lib/studio/detail";
import { around, layoutTree, type Box, type StudioLayout } from "@/lib/studio/layout";
import type { OpenedChoice } from "@/lib/studio/opened";
import { buildTree, FAMILY, ITEM, WITHHELD, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import { placeInTree } from "@/lib/studio/keys";
import { MAX_DRAWN } from "@/lib/studio/visible";
import { BotNode, type BotShow } from "./BotNode";
import { CompanyNode } from "./CompanyNode";
import { FamilyNode, ItemNode, WithheldNode } from "./ItemNode";
import { PersonNode } from "./PersonNode";
import { PlainNode } from "./PlainNode";
import { StudioCanvas } from "./StudioCanvas";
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
  bots: number;
  needing: number;
}

/** One node, drawn again only when something of its own changed. */
const DrawnNode = memo(function DrawnNode({ onChoose, onRetry, state, item, from, show, bots, needing, ...placed }: Drawn) {
  const choose = () => onChoose(placed.node);
  switch (placed.node.kind) {
    case STUDIO_ROOT: return <CompanyNode {...placed} bots={bots} needing={needing} onChoose={choose} />;
    case "unit": return <UnitNode {...placed} bots={bots} needing={needing} paused={state === "paused"} onChoose={choose} />;
    case "bot": return <BotNode {...placed} show={show} paused={state === "paused"} onChoose={choose} />;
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

/** The room a unit's area leaves around it: less for an inner one, so that it fits inside the outer one, and never enough
 * to reach the next unit (the room between siblings, in layout.ts). */
const roomAround = ({ level }: TreeNode, { height }: Box): number => height * 0.22 * 0.7 ** (level - 2);

/** The area around each unit and what is drawn of it. */
function areasOf(tree: StudioTree, { boxes }: StudioLayout): { key: string; box: Box }[] {
  const inside = new Map<string, Box[]>();
  for (const [key, box] of boxes) for (let at: string | null = key; at !== null; at = tree.nodes.get(at)!.parent) {
    if (tree.nodes.get(at)!.kind === "unit") inside.set(at, [...(inside.get(at) ?? []), box]);
  }
  return [...inside].map(([key, held]) => {
    const { x, y, width, height } = around(held), room = roomAround(tree.nodes.get(key)!, boxes.get(key)!);
    return { key, box: { x: x - room, y: y - room, width: width + room * 2, height: height + room * 2 } };
  });
}

const touches = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The units' areas and the lines from each node to its branch, where something of the map is drawn. */
const Ground = memo(function Ground({ tree, layout, keys }: { tree: StudioTree; layout: StudioLayout; keys: readonly string[] }) {
  const areas = useMemo(() => areasOf(tree, layout), [tree, layout]);
  if (!keys.length) return null;
  const { boxes, edges } = layout, seen = around(keys.map((key) => boxes.get(key)!));
  const lines = edges.flatMap(({ from, to }) => {
    const a = boxes.get(from)!, b = boxes.get(to)!, end = tree.nodes.get(to)!, left = end.side === "left";
    if (!touches(around([a, b]), seen)) return [];
    const x1 = left ? a.x : a.x + a.width, y1 = a.y + a.height / 2, room = end.kind === "unit" ? roomAround(end, b) : 0, x2 = left ? b.x + b.width + room : b.x - room, y2 = b.y + b.height / 2, middle = (x1 + x2) / 2;
    return [`M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`];
  });
  return <>
    {areas.filter(({ box }) => touches(box, seen)).map(({ key, box }) => <div key={key} aria-hidden data-studio-area={key}
      className="pointer-events-none absolute bg-ink/[0.04]" style={{ left: box.x, top: box.y, width: box.width, height: box.height, borderRadius: boxes.get(key)!.height * 0.3 }} />)}
    <svg aria-hidden className="pointer-events-none absolute start-0 top-0 size-px overflow-visible">
      <path d={lines.join("")} fill="none" className="stroke-hairline" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  </>;
});

const NO_BOTS: ReadonlySet<string> = new Set();

/** The organisation as a tree on the map, with the detail the zoom allows. */
export function StudioTreeView({ view, camera, look, bots, person, choice, onChoice, onChoose, onOpen, onRetry, goTo, onBackgroundClick }: {
  view: StudioView;
  camera: Camera;
  look: StudioLook;
  /** By node id. A bot left out shows only what the reading says of it. */
  bots: ReadonlyMap<string, BotShow>;
  /** The node id of the person who looks, whose own bots show from the start. */
  person?: string;
  /** What the person opened and closed. An empty one follows the zoom. */
  choice: OpenedChoice;
  onChoice: (choice: OpenedChoice) => void;
  onChoose: (node: TreeNode) => void;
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
  const keyboard = useTreeKeys({ camera, whole, tree, opened, layout, showing: { detail, look, advanced }, person, choice, goTo, onChoice, onToggle: toggle, onChoose, onOpen, onRetry });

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

  return <div className="relative size-full">
    <div {...keyboard.props} className="size-full"><StudioCanvas camera={camera} layout={layout} kept={keyboard.stop} onBackgroundClick={onBackgroundClick}>
    {(keys) => <>
      <Ground tree={tree} layout={layout} keys={keys} />
      {keys.map((key) => {
        const node = tree.nodes.get(key)!, item = node.kind === ITEM ? items.get(node.id) : undefined;
        const held = inside.get(key) ?? NO_BOTS;
        let needing = 0;
        for (const id of held) if (bots.get(id)?.state === "needs-you") needing++;
        return <DrawnNode key={key} node={node} box={layout.boxes.get(key)!} detail={detail} open={opened.has(key)} stop={key === keyboard.stop} {...countIn(tree, key)} state={nodes.get(node.id)?.state}
          item={item} from={item?.origin.from === undefined ? undefined : nodes.get(item.origin.from)?.name} show={bots.get(node.id)} bots={held.size} needing={needing}
          onToggle={toggle} onChoose={choose} onRetry={retry} />;
      })}
      <Ceiling reached={keys.length >= MAX_DRAWN} detail={detail} onReached={store.crowded} />
    </>}
  </StudioCanvas></div>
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
  if (known.key !== bot?.key) setKnown({ key: bot?.key, word: show?.word, said: "" });
  else if (known.word !== show?.word) setKnown({ key: bot?.key, word: show?.word, said: bot && show ? `${bot.name}, ${show.word}` : "" });
  return <span aria-live="polite" className="sr-only">{known.said}</span>;
}

/** With as many nodes as may be drawn at once, each shows less. */
function Ceiling({ reached, detail, onReached }: { reached: boolean; detail: Detail; onReached: () => void }) {
  useLayoutEffect(() => { if (reached) onReached(); }, [reached, detail, onReached]);
  return null;
}
