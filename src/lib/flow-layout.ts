// Where each step of a flow is drawn: columns by the longest path, and where the person left the ones they moved. A link
// that skips a column gets a lane of its own there, so no line runs over a step.
import type { ChannelCatalog, FlowDocument, FlowLink, FlowNode } from "../../shared/event-channel";
import { nodeById, stepOf, waysFrom } from "./flow-links";
import { stepSummary } from "./flow-words";
import { parsePositions, type Point, type Tile, type View } from "./node-canvas";

/** Pixels of the board. FlowStep.tsx draws a step with these same heights. */
export const STEP = { width: 248, head: 44, option: 38, optionsEnd: 10, way: 34 } as const;
const GAP = { x: 88, y: 40, lane: 14 } as const, EDGE = 40;

export interface FlowLine { link: FlowLink; points: Point[]; path: string }
/** `tiles` go in reading order: by column, then from the top, wherever the person moved them. */
export interface FlowLayout { tiles: Tile[]; lines: FlowLine[] }

/** A step whose only way out has no name leaves from its head; the others, from a row each. */
export const rowsOf = (catalog: ChannelCatalog, node: FlowNode): string[] => waysFrom(catalog, node).filter((from) => from !== node.id);
function heightOf(catalog: ChannelCatalog, node: FlowNode): number {
  const options = stepSummary(catalog, node).length;
  return STEP.head + (options ? options * STEP.option + STEP.optionsEnd : 0) + rowsOf(catalog, node).length * STEP.way;
}
/** Where a way out leaves its step, from the step's corner. */
export function wayAt(catalog: ChannelCatalog, node: FlowNode, from: string): Point {
  const rows = rowsOf(catalog, node), at = rows.indexOf(from);
  return { x: STEP.width, y: at < 0 ? STEP.head / 2 : heightOf(catalog, node) - (rows.length - at - 0.5) * STEP.way };
}
export const entryAt: Point = { x: 0, y: STEP.head / 2 };

export function linePath(points: readonly Point[]): string {
  return points.slice(1).reduce((path, end, at) => {
    const from = points[at]!, bend = Math.max(24, Math.abs(end.x - from.x) / 2);
    return `${path} ${from.y === end.y && end.x > from.x ? `L ${end.x} ${end.y}` : `C ${from.x + bend} ${from.y} ${end.x - bend} ${end.y} ${end.x} ${end.y}`}`;
  }, `M ${points[0]!.x} ${points[0]!.y}`);
}

/** Each step's column. Links that go round, which only a draft may have, count until they close the circle. */
function columnsOf(flow: FlowDocument): Map<string, number> {
  const order: string[] = [], state = new Map<string, "open" | "done">(), forward: [string, string][] = [];
  const visit = (id: string) => {
    state.set(id, "open");
    for (const [from, to] of flow.links) {
      if (stepOf(from) !== id || !nodeById(flow, to) || state.get(to) === "open") continue;
      forward.push([id, to]);
      if (!state.has(to)) visit(to);
    }
    state.set(id, "done");
    order.unshift(id);
  };
  const entered = new Set(flow.links.map(([, to]) => to));
  for (const { id } of [...flow.nodes.filter((node) => !entered.has(node.id)), ...flow.nodes]) if (!state.has(id)) visit(id);
  const columns = new Map(order.map((id) => [id, 0]));
  for (const id of order) for (const [from, to] of forward) if (from === id) columns.set(to, Math.max(columns.get(to)!, columns.get(id)! + 1));
  return columns;
}

export function layoutFlow(catalog: ChannelCatalog, flow: FlowDocument, moved: Readonly<Record<string, Point>> = {}): FlowLayout {
  const links = flow.links.filter(([from, to]) => nodeById(flow, stepOf(from)) && nodeById(flow, to)), columns = columnsOf(flow);
  const tiles = new Map<string, Tile>(), lanes = new Map<FlowLink, Point[]>(), order: string[] = [];
  const leaves = (link: FlowLink): Point => {
    const lane = lanes.get(link)?.at(-1), id = stepOf(link[0]), tile = tiles.get(id)!, way = wayAt(catalog, nodeById(flow, id)!, link[0]);
    return lane ?? { x: tile.x + way.x, y: tile.y + way.y };
  };
  for (let column = 0; column <= Math.max(-1, ...columns.values()); column++) {
    const x = EDGE + column * (STEP.width + GAP.x);
    const wants: { y: number; height: number; gap: number; put: (y: number) => void }[] = [];
    for (const node of flow.nodes) {
      if (columns.get(node.id) !== column) continue;
      const from = links.filter(([one, to]) => to === node.id && columns.get(stepOf(one))! < column).map((link) => leaves(link).y), height = heightOf(catalog, node);
      wants.push({ y: (from.length ? from.reduce((sum, y) => sum + y, 0) / from.length : 0) - entryAt.y, height, gap: GAP.y, put: (y) => { tiles.set(node.id, { key: node.id, x, y, width: STEP.width, height }); order.push(node.id); } });
    }
    for (const link of links) {
      if (columns.get(stepOf(link[0]))! >= column || columns.get(link[1])! <= column) continue;
      wants.push({ y: leaves(link).y - GAP.lane / 2, height: GAP.lane, gap: GAP.lane, put: (y) => lanes.set(link, [...lanes.get(link) ?? [], { x, y: y + GAP.lane / 2 }, { x: x + STEP.width, y: y + GAP.lane / 2 }]) });
    }
    wants.sort((one, other) => one.y - other.y);
    let next = -Infinity;
    const placed = wants.map(({ y, height, gap }) => { const at = Math.max(y, next); next = at + height + gap; return at; });
    // Pushed down to fit, the column goes back to being centred on what leads to it.
    const shift = placed.reduce((sum, y, at) => sum + y - wants[at]!.y, 0) / (placed.length || 1);
    placed.forEach((y, at) => wants[at]!.put(y - shift));
  }
  const top = Math.min(...[...tiles.values()].map(({ y }) => y), ...[...lanes.values()].flat().map(({ y }) => y));
  const down = (point: Point): Point => ({ x: point.x, y: point.y - top + EDGE });
  const drawn = new Map([...tiles].map(([id, tile]) => [id, { ...tile, ...(Object.hasOwn(moved, id) ? moved[id] : down(tile)) }]));
  const lines = links.map((link): FlowLine => {
    const id = stepOf(link[0]), from = drawn.get(id)!, to = drawn.get(link[1])!, way = wayAt(catalog, nodeById(flow, id)!, link[0]);
    // The lanes were made for where the steps were.
    const between = Object.hasOwn(moved, id) || Object.hasOwn(moved, link[1]) ? [] : (lanes.get(link) ?? []).map(down);
    const points = [{ x: from.x + way.x, y: from.y + way.y }, ...between, { x: to.x + entryAt.x, y: to.y + entryAt.y }];
    return { link, points, path: linePath(points) };
  });
  return { tiles: order.map((id) => drawn.get(id)!), lines };
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const placesKey = (person: string, channel: string) => `dmz-channel-places:${person}:${channel}`;

export function readPositions(person: string, channel: string, store: Store = localStorage): Record<string, Point> {
  try { return parsePositions(store.getItem(placesKey(person, channel))); } catch { return {}; }
}
export function savePositions(person: string, channel: string, flow: FlowDocument, moved: Readonly<Record<string, Point>>, store: Store = localStorage): void {
  const kept = Object.entries(moved).filter(([id]) => nodeById(flow, id));
  try { if (kept.length) store.setItem(placesKey(person, channel), JSON.stringify(Object.fromEntries(kept))); else store.removeItem(placesKey(person, channel)); } catch {}
}

const ROOM = { side: 16, bottom: 70 };
/** The view moved no more than it takes to show a step whole. `covered` is the width a panel hides at the end. */
export function intoView(view: View, tile: Tile, size: { width: number; height: number }, covered = 0): View {
  const shift = (start: number, length: number, end: number) => (start + length > end ? Math.max(end - start - length, ROOM.side - start) : start < ROOM.side ? ROOM.side - start : 0);
  const { x, y, scale } = view;
  const dx = shift(x + tile.x * scale, tile.width * scale, size.width - covered - ROOM.side), dy = shift(y + tile.y * scale, tile.height * scale, size.height - ROOM.bottom);
  return dx || dy ? { x: x + dx, y: y + dy, scale } : view;
}
