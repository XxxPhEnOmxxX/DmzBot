// Where what is open on a bot goes in the tree, and how the camera comes to it (2026-12-27-87). The node takes the place
// of its family's, or is the bot's own for the card, and tells itself what was drawn under it.
import type { StudioView } from "../../../../shared/studio";
import { brought, type Box, type Size, type View } from "../camera";
import type { Side } from "../tree";
import { FAMILY, familyKey, familyId, type StudioTree, type TreeNode } from "../tree";
import { OPEN_SCALE, type Family, type OpenWhat } from "./open-nodes";

/** The families of the reading that each node of the configuration holds. */
export const CODES: Readonly<Record<Family, readonly string[]>> = {
  tools: ["mcp", "app"], folders: ["folder"], memory: ["memory"], skills: ["skill"], routines: ["routine"], links: ["link"], channels: ["channel"],
};
export const familyOf = (code: string): Family | undefined => (Object.keys(CODES) as Family[]).find((family) => CODES[family].includes(code));

/** `bot` is the id of its node. */
export interface OpenPlace { bot: string; what: OpenWhat }
/** What opens as the node itself, not as a family under it. */
const isNode = (what: OpenWhat) => what === "card" || what === "channel" || what === "unit" || what === "person";
type OpenAt = ReadonlyMap<string, OpenPlace>;
const NOWHERE: OpenAt = new Map();

/** The place of each thing that is open, by key, and the tree with a node for a family the bot has nothing of. What a
 * person may not see of a bot does not open; the memory does, for the notes there that are the person's own. A bot drawn in several places opens in the first. */
export function openPlaces(whole: StudioTree, view: StudioView, open: ReadonlyMap<string, OpenWhat>): { tree: StudioTree; at: OpenAt } {
  if (!open.size) return { tree: whole, at: NOWHERE };
  const withheld = new Set(view.nodes.flatMap(({ id, items }) => (items ? [id] : []))), at = new Map<string, OpenPlace>(), added = new Map<string, TreeNode>();
  for (const [bot, what] of open) {
    const key = whole.places.get(bot)?.[0], node = key === undefined ? undefined : whole.nodes.get(key)!;
    if (!node || (what !== "card" && what !== "memory" && withheld.has(bot))) continue;
    if (isNode(what)) { at.set(node.key, { bot, what }); continue; }
    const code = CODES[what][0]!, own = node.children.find((child) => isOf(whole.nodes.get(child)!, what)), made = own ?? familyKey(node.key, bot, code);
    if (own === undefined) added.set(node.key, { key: made, id: familyId(bot, code), kind: FAMILY, name: code, parent: node.key, children: [], level: node.level + 1, ...(node.side && { side: node.side }) });
    at.set(made, { bot, what });
  }
  if (!added.size) return { tree: whole, at };
  const nodes = new Map<string, TreeNode>(), places = new Map(whole.places);
  for (const [key, node] of whole.nodes) {
    const more = added.get(key);
    nodes.set(key, more ? { ...node, children: [more.key, ...node.children] } : node);
    if (!more) continue;
    nodes.set(more.key, more);
    places.set(more.id, [more.key]);
  }
  return { tree: { root: whole.root, nodes, places }, at };
}

const isOf = ({ kind, name }: TreeNode, family: Family) => kind === FAMILY && CODES[family].includes(name);

/** `shown` and `opened` with what is open in them, at any level that draws the bot. `near` is close enough to draw it
 * whole: farther out the node is there as its summary, and the card is the bot as usual. */
export function arrangeOpen(whole: StudioTree, shown: StudioTree, opened: ReadonlySet<string>, at: OpenAt, near: boolean): { tree: StudioTree; opened: ReadonlySet<string> } {
  const of = new Map<string, { key: string; what: OpenWhat }>();
  for (const [key, { what }] of at) {
    const own = isNode(what), bot = own ? key : whole.nodes.get(key)!.parent!;
    if (shown.nodes.has(bot) && (near || !own)) of.set(bot, { key, what });
  }
  if (!of.size) return { tree: shown, opened };
  const nodes = new Map<string, TreeNode>(), places = new Map<string, string[]>(), now = new Set(opened);
  const keep = (node: TreeNode) => {
    const open = of.get(node.key);
    let { children } = node;
    if (open?.what === "card") { children = []; now.delete(node.key); }
    // Any other node keeps what is under it: a channel its groups, a group, the company and a person what hangs from them.
    else if (open && !isNode(open.what)) {
      const { key, what } = open, before = new Set(children);
      children = whole.nodes.get(node.key)!.children.filter((one) => one === key || (before.has(one) && !isOf(whole.nodes.get(one)!, what as Family)));
      now.add(node.key);
      now.delete(key);
    }
    nodes.set(node.key, children === node.children ? node : { ...node, children });
    places.set(node.id, [...(places.get(node.id) ?? []), node.key]);
    for (const key of children) keep(key === open?.key ? { ...whole.nodes.get(key)!, children: [] } : shown.nodes.get(key)!);
  };
  keep(shown.nodes.get(shown.root)!);
  return { tree: { root: shown.root, nodes, places }, opened: now };
}

/** What an open node takes of its box at this zoom: under life size as much of the screen as at it, on the side it
 * hangs from. */
export function faceOf(box: Box, side: Side | undefined, scale: number): Box {
  const part = OPEN_SCALE / Math.min(1, Math.max(OPEN_SCALE, scale)), width = box.width * part;
  return { x: side === "left" ? box.x + box.width - width : box.x, y: box.y, width, height: box.height * part };
}

/** The corner that stays where it was as the node opens, grows and closes: where its name begins. */
export const cornerOf = ({ x, y, width }: Box, side: Side | undefined) => ({ x: side === "left" ? x + width : x, y });

/** What the small map and the message bar take at the foot of the map. */
const FOOT = 126, EDGES = 48, MARGIN = 12;
/** The view moved by no more than it takes for the box to be in it, over the foot of the map where there is room for that. */
export function broughtClear(view: View, box: Box, size: Size): View {
  const room = size.height - FOOT;
  return brought(view, box, box.height * view.scale + EDGES <= room ? { width: size.width, height: room } : size);
}

/** From here to the node at life size or closer, whole on the screen; the same view when it already is. */
export function viewToOpen(view: View, box: Box, side: Side | undefined, size: Size): View {
  const scale = Math.max(1, view.scale), corner = cornerOf(box, side);
  const close = scale === view.scale ? view : { x: view.x + corner.x * (view.scale - scale), y: view.y + corner.y * (view.scale - scale), scale };
  const face = faceOf(box, side, scale), next = broughtClear(close, face, size), around = MARGIN / scale;
  // Asked again halfway there, one that only touches the edge would be left on it.
  return next === view || face.width * scale + EDGES > size.width ? next
    : broughtClear(close, { x: face.x - around, y: face.y - around, width: face.width + around * 2, height: face.height + around * 2 }, size);
}
