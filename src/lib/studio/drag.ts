// Where a node of the map may be put, by the pointer or by the menu (2026-12-27-86). Who may do what comes with the
// reading, as `can`; the server asks it all again.
import { studioItemId, type StudioAction, type StudioView } from "../../../shared/studio";
import { areasOf } from "./areas";
import type { Box, StudioLayout } from "./layout";
import { FAMILY, ITEM, type Side, type StudioTree, type TreeNode } from "./tree";

/** What may be given to a group or to the whole company: a tool server or a connected app. */
export interface Tool { family: "mcp" | "app"; name: string }
/** `parent`, `after` and `unit` are node ids; a null `after` is the first place, and a null `unit` is no unit at all: of a
 * tool, `release`, the whole company. */
export type Arrange = { kind: "arrange"; parent: string; after: string | null; side?: Side };
export type Move = { kind: "move"; unit: string | null; allowed: boolean; reason?: string; release?: Tool };
export type Drop = Arrange | Move;

export interface Moving {
  key: string;
  id: string;
  /** Whether its branch may be put in order by this person. */
  arranges: boolean;
  /** What is taken, when it is no node of the structure. */
  tool?: Tool;
  can: ReadonlyMap<string, readonly StudioAction[]>;
}

const ask = ({ can }: Pick<Moving, "can">, id: string, op: string) => can.get(id)?.find((one) => one.op === op);

const actions = new WeakMap<StudioView["nodes"], Moving["can"]>();
/** Kept for each reading: it is asked for every node drawn. */
function actionsOf(nodes: StudioView["nodes"]): Moving["can"] {
  const held = actions.get(nodes) ?? new Map(nodes.map((one) => [one.id, one.can]));
  actions.set(nodes, held);
  return held;
}

/** The tool this place shows, as the release names it: the end of its item's id. */
function toolOf(tree: StudioTree, { id, kind, parent }: TreeNode): Tool | undefined {
  const group = kind === ITEM && parent !== null ? tree.nodes.get(parent)! : undefined, family = group?.kind === FAMILY ? group.name : undefined;
  if (!group || (family !== "mcp" && family !== "app")) return undefined;
  return { family, name: id.slice(studioItemId(tree.nodes.get(group.parent!)!.id, family, "").length) };
}

/** What it takes to move this place, or null when this person may neither arrange it nor move it. */
export function movingOf({ nodes }: Pick<StudioView, "nodes">, tree: StudioTree, key: string): Moving | null {
  const node = tree.nodes.get(key), parent = node && node.parent !== null ? tree.nodes.get(node.parent) : undefined;
  if (!node || !parent) return null;
  const can = actionsOf(nodes), tool = toolOf(tree, node);
  if (tool) return [...can.keys()].some((id) => ask({ can }, id, "release_resource")?.allowed) ? { key, id: node.id, arranges: false, tool, can } : null;
  const arranges = ask({ can }, node.id, "arrange") !== undefined && ask({ can }, parent.id, "arrange")?.allowed === true;
  return arranges || ask({ can }, node.id, "move_bot")?.allowed || ask({ can }, node.id, "change_group")?.allowed ? { key, id: node.id, arranges, can } : null;
}

/** The siblings that have an order, on one side for those of the company. */
const row = (tree: StudioTree, { can }: Moving, parent: string, side: Side | undefined): TreeNode[] =>
  tree.nodes.get(parent)!.children.map((key) => tree.nodes.get(key)!).filter((one) => ask({ can }, one.id, "arrange") !== undefined && (parent !== tree.root || one.side === side));

/** After `after` on that side, or null when it is there already. */
function arrangeTo(tree: StudioTree, moving: Moving, side: Side | undefined, after: string | null): Arrange | null {
  const node = tree.nodes.get(moving.key)!, parent = node.parent!, top = parent === tree.root;
  if (!moving.arranges) return null;
  if (!top || side === node.side) {
    const siblings = row(tree, moving, parent, node.side), at = siblings.findIndex(({ key }) => key === node.key);
    if ((siblings[at - 1]?.id ?? null) === after) return null;
  }
  return { kind: "arrange", parent: tree.nodes.get(parent)!.id, after, ...(top && side && { side }) };
}

const within = (key: string, branch: string) => key === branch || key.startsWith(`${branch}/`);
const refusal = (unit: string | null, reason: string | undefined, release?: Tool): Move => ({ kind: "move", unit, allowed: false, ...(reason !== undefined && { reason }), ...(release && { release }) });

/** To who gets the tool: the company, a group or a bot. */
function releaseTo({ can }: Moving, tool: Tool, tree: StudioTree, key: string): Move {
  const { id, kind, children } = tree.nodes.get(key)!, unit = key === tree.root ? null : id;
  const own = children.map((child) => tree.nodes.get(child)!).find((child) => child.kind === FAMILY && child.name === tool.family);
  if (own?.children.some((child) => tree.nodes.get(child)!.id === studioItemId(id, tool.family, tool.name))) return refusal(unit, "has-tool", tool);
  const may = ask({ can }, id, "release_resource");
  return may?.allowed === false ? refusal(unit, may.reason, tool) : { kind: "move", unit, allowed: true, release: tool };
}

/** Whether letting the tool go on this card would give it. */
export function takesTool(tree: StudioTree, moving: Moving, key: string): boolean {
  if (!moving.tool || key === tree.nodes.get(tree.nodes.get(moving.key)!.parent!)!.parent) return false;
  return releaseTo(moving, moving.tool, tree, key).allowed;
}

/** Into a unit, or into none. A unit whose action the reading does not bring is left for the server to answer. */
function moveTo(moving: Moving, tree: StudioTree, key: string): Move {
  if (moving.tool) return releaseTo(moving, moving.tool, tree, key);
  const { id } = tree.nodes.get(key)!, unit = key === tree.root ? null : id;
  if (tree.nodes.get(moving.key)!.kind === "unit") return within(key, moving.key) ? refusal(unit, "inside-itself") : { kind: "move", unit, allowed: true };
  const refused = [ask(moving, moving.id, "move_bot"), ask(moving, id, "receive_bot")].find((one) => one?.allowed === false);
  return refused ? refusal(unit, refused.reason) : { kind: "move", unit, allowed: true };
}

const holds = ({ x, y, width, height }: Box, point: { x: number; y: number }) => point.x >= x && point.y >= y && point.x <= x + width && point.y <= y + height;

/** The middle of a card, where a unit is let go to go inside: nearer its edges, it goes between it and the next. */
const middleOf = ({ x, y, width, height }: Box): Box => ({ x, y: y + height / 4, width, height: height / 2 });

/** Who gets the tool let go here. Above where it already is, only the card itself: a short gesture is no gift. */
function releaseAt(tree: StudioTree, layout: StudioLayout, moving: Moving, point: { x: number; y: number }): Move | null {
  const cards = [...layout.boxes].filter(([, box]) => holds(box, point)).map(([key]) => tree.nodes.get(key)!), holder = tree.nodes.get(tree.nodes.get(moving.key)!.parent!)!.parent!;
  const card = cards.find(({ key, kind }) => kind === "bot" || kind === "unit" || key === tree.root);
  if (card) return card.key === holder ? null : moveTo(moving, tree, card.key);
  const area = areasOf(tree, layout).filter(({ box }) => holds(box, point)).map(({ key }) => tree.nodes.get(key)!).sort((a, b) => b.level - a.level)[0];
  return area && !within(moving.key, area.key) ? moveTo(moving, tree, area.key) : null;
}

/** What letting go at this point of the map does; null when it is nothing. */
export function dropAt(tree: StudioTree, layout: StudioLayout, moving: Moving, point: { x: number; y: number }): Drop | null {
  if (moving.tool) return releaseAt(tree, layout, moving, point);
  const node = tree.nodes.get(moving.key)!, home = node.parent!, company = layout.boxes.get(tree.root)!;
  const under = areasOf(tree, layout).filter(({ box }) => holds(box, point)).map(({ key }) => tree.nodes.get(key)!).sort((a, b) => b.level - a.level)[0];
  let target: string | null = under?.key ?? (home === tree.root || holds(company, point) ? tree.root : null);
  if (node.kind === "unit" && ask(moving, node.id, "change_group")?.allowed) {
    const into = [...layout.boxes].find(([key, box]) => key !== node.key && key !== home && (key === tree.root || tree.nodes.get(key)!.kind === "unit") && holds(middleOf(box), point));
    if (into) return moveTo(moving, tree, into[0]);
  }
  if (node.kind !== "bot") {
    // Only its order changes: over what hangs from the same parent, itself included, it is among its siblings.
    while (target !== null && target !== home) target = tree.nodes.get(target)!.parent;
  }
  if (target === null) return null;
  if (target !== home) return moveTo(moving, tree, target);
  if (home === tree.root && holds(company, point)) return null;
  const { x, width } = company, side = home === tree.root ? (point.x < x + width / 2 ? "left" : "right") : node.side;
  const above = row(tree, moving, home, side).filter(({ key }) => {
    const box = layout.boxes.get(key);
    return key !== node.key && box !== undefined && box.y + box.height / 2 < point.y;
  });
  return arrangeTo(tree, moving, side, above.at(-1)?.id ?? null);
}

/** One place up or down among its siblings; null at the end. */
export function stepOf(tree: StudioTree, moving: Moving, by: -1 | 1): Arrange | null {
  const node = tree.nodes.get(moving.key)!, siblings = row(tree, moving, node.parent!, node.side), at = siblings.findIndex(({ key }) => key === node.key);
  if (!siblings[at + by]) return null;
  return arrangeTo(tree, moving, node.side, siblings[by === 1 ? at + 1 : at - 2]?.id ?? null);
}

/** To the end of the other side of the company; null for what does not hang from it. */
export function acrossOf(tree: StudioTree, moving: Moving): Arrange | null {
  const node = tree.nodes.get(moving.key)!, side = node.side === "left" ? "right" : "left";
  return node.parent === tree.root ? arrangeTo(tree, moving, side, row(tree, moving, tree.root, side).at(-1)?.id ?? null) : null;
}

/** Every unit a bot or a unit could go to or a tool be given to, in the order of the tree, and none, or the company, at the end. */
export function destinationsOf(tree: StudioTree, moving: Moving): { key: string; drop: Move }[] {
  const { kind, parent } = tree.nodes.get(moving.key)!, home = moving.tool ? tree.nodes.get(parent!)!.parent : parent;
  if (!moving.tool && kind !== "bot" && !(kind === "unit" && ask(moving, moving.id, "change_group")?.allowed)) return [];
  return [...[...tree.nodes.values()].filter((one) => one.kind === "unit").map(({ key }) => key), tree.root].filter((key) => key !== home && key !== moving.key).map((key) => ({ key, drop: moveTo(moving, tree, key) }));
}

/** Where it would go between its siblings, as a box without height; null when nothing drawn says where. */
export function slotOf(tree: StudioTree, layout: StudioLayout, moving: Moving, { after, side }: Arrange): Box | null {
  const node = tree.nodes.get(moving.key)!;
  const drawn = row(tree, moving, node.parent!, side ?? node.side).filter(({ key }) => key !== node.key && layout.boxes.has(key));
  const at = drawn.findIndex(({ id }) => id === after), above = at < 0 ? undefined : layout.boxes.get(drawn[at]!.key), next = drawn[at + 1], below = next && layout.boxes.get(next.key);
  const beside = above ?? below;
  if (!beside) return null;
  const room = beside.height * 0.15;
  return { x: beside.x, width: beside.width, height: 0, y: above && below ? (above.y + above.height + below.y) / 2 : above ? above.y + above.height + room : below!.y - room };
}
