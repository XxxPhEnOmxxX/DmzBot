// How much each node shows at the size it appears (2026-12-27-86): four levels, what belongs in each and how large it is
// drawn, so that a level's text is never under 12 pixels on the screen.
import { STUDIO_ROOT } from "../../../shared/studio";
import { MAX_SCALE, MIN_SCALE, type Camera, type Point } from "./camera";
import type { Box, Size } from "./layout";
import { openedByDefault, openedWith, type OpenedChoice } from "./opened";
import { FAMILY, isStructure, type StudioTree, type TreeNode } from "./tree";

/** 1: the company and its units. 2: bots by name. 3: bots in full. 4: what each bot has. */
export type Detail = 1 | 2 | 3 | 4;
export type StudioLook = "structure" | "resources" | "links" | "activity" | "demands" | "operation";
/** The looks that take the map's place: boards and lists of work, with `features.singleLine` on. */
export type WorkLook = Extract<StudioLook, "demands" | "operation">;
export const isWorkLook = (look: StudioLook): look is WorkLook => look === "demands" || look === "operation";

/** Where each level gives way to the next. */
const EDGES = [0.5, 0.78, 1.16] as const;
const SLACK = 0.03;

/** The level at `scale`, coming from `previous`: near an edge it stays, so it never wavers. */
export function detailAt(scale: number, previous: Detail): Detail {
  let detail: number = previous;
  while (detail < 4 && scale > EDGES[detail - 1]! + SLACK) detail++;
  while (detail > 1 && scale < EDGES[detail - 2]! - SLACK) detail--;
  return detail as Detail;
}

export const smallestScale = (detail: Detail): number => (detail === 1 ? MIN_SCALE : EDGES[detail - 2]! - SLACK);

/** The smallest text a node is written with. */
export const BASE_TEXT = 12;
/** How much larger than written a level's nodes are drawn: at its smallest zoom they show at their own size. */
export const enlargement = (detail: Detail): number => 1 / smallestScale(detail);

const RESOURCE: Size = { width: 200, height: 40 };
const LABEL: Size = { width: 184, height: 36 };
/** A person a bot turns to: what for is a sentence. */
const TURNED_TO: Size = { width: 264, height: 36 };
export const CARD_HEIGHT = 76;
/** Under what a bot's card says, at the closest level. */
const SCREEN = 152;
/** As written, in pixels. `screen`: the bot's computer shows on its card. */
export function writtenSize({ kind, missing, role }: Pick<TreeNode, "kind" | "missing" | "role">, detail: Detail, screen = false): Size {
  if (kind === STUDIO_ROOT) return { width: 264, height: 56 };
  if (kind === "unit") return { width: 236, height: 48 };
  if (kind === "bot") return detail < 3 ? { width: 168, height: 32 } : { width: 248, height: CARD_HEIGHT + (screen && detail === 4 ? SCREEN : 0) };
  if (kind === FAMILY && !missing) return { width: 160, height: 28 };
  if (kind === "person" && role === "resource") return TURNED_TO;
  return isStructure(kind) ? LABEL : RESOURCE;
}

export function sizeAt(detail: Detail, screens?: ReadonlySet<string>): (node: TreeNode) => Size {
  const larger = enlargement(detail);
  return (node) => {
    const { width, height } = writtenSize(node, detail, screens?.has(node.id));
    return { width: Math.ceil(width * larger), height: Math.ceil(height * larger) };
  };
}

const SIMPLE = new Set([STUDIO_ROOT, "unit", "bot", "person", "people"]);
/** Simple shows the company, its units, bots and people, those no unit shows included. Advanced shows every kind, and what each has where the look is
 * about the structure or the resources. */
export function kindsFor(advanced: boolean, look: StudioLook): (kind: string) => boolean {
  if (!advanced) return (kind) => SIMPLE.has(kind);
  const resources = look === "structure" || look === "resources";
  return (kind) => resources || isStructure(kind);
}

export interface Showing {
  detail: Detail;
  look: StudioLook;
  advanced: boolean;
  /** The bots whose computer shows on their card, by node id. */
  screens?: ReadonlySet<string>;
}

/** The tree without what this level, look and mode leave out. */
export function treeAt(tree: StudioTree, { detail, look, advanced }: Showing): StudioTree {
  const allowed = kindsFor(advanced, look), close = detail === 4 || look === "resources";
  const shows = (node: TreeNode, parent: TreeNode): boolean => {
    if (detail === 1) return node.kind === "unit";
    // What a bot has shows when the bot is open; what a unit has would come with the unit, long before it can be read.
    return allowed(node.kind) && (isStructure(node.kind) || parent.kind === "bot" || !isStructure(parent.kind) || close);
  };
  const nodes = new Map<string, TreeNode>(), places = new Map<string, string[]>();
  const keep = (node: TreeNode) => {
    const children = node.children.filter((key) => shows(tree.nodes.get(key)!, node));
    nodes.set(node.key, children.length === node.children.length ? node : { ...node, children });
    places.set(node.id, [...(places.get(node.id) ?? []), node.key]);
    for (const key of children) keep(tree.nodes.get(key)!);
  };
  keep(tree.nodes.get(tree.root)!);
  return { root: tree.root, nodes, places };
}

/** What is open: the units that fit at first, the bots once close enough or in the look of resources, and over both
 * what the person chose. With nothing chosen, the zoom decides. `tree` is the whole one, `person` the node of who looks. */
export function openedAt(tree: StudioTree, { detail, look, advanced, choice, person }: Showing & { choice: OpenedChoice; person?: string }): ReadonlySet<string> {
  const opened = new Set(openedByDefault(treeAt(tree, { detail: 3, look: "structure", advanced }), undefined, person));
  if (detail === 4 || look === "resources") for (const { key, kind, children } of tree.nodes.values()) if (kind === "bot" && children.length) opened.add(key);
  return openedWith(opened, choice);
}

/** What the list draws: the company, its units, people and bots, without what they have. */
export const structureOf = (tree: StudioTree, advanced: boolean): StudioTree => treeAt(tree, { detail: 3, look: "links", advanced });
export const openedForList = (tree: StudioTree, { advanced, choice, person }: Pick<Showing, "advanced"> & { choice: OpenedChoice; person?: string }): ReadonlySet<string> =>
  openedWith(openedByDefault(structureOf(tree, advanced), undefined, person), choice);

const branchesOf = (tree: StudioTree) => [...tree.nodes.values()].filter(({ key, kind, children }) => key !== tree.root && children.length > 0 && kind !== FAMILY);
export const expandAll = (tree: StudioTree): OpenedChoice => new Map([[tree.root, true], ...branchesOf(tree).map(({ key }) => [key, true] as const)]);
export const collapseAll = (tree: StudioTree): OpenedChoice => new Map(branchesOf(tree).map(({ key }) => [key, false] as const));

/** Where a point of one layout is in another: on the same spot of the nearest node, or of the closest one above it that
 * is still drawn. */
export function carried(before: { boxes: ReadonlyMap<string, Box> }, after: { boxes: ReadonlyMap<string, Box> }, point: Point): Point {
  let nearest: string | null = null, least = Infinity;
  for (const [key, { x, y, width, height }] of before.boxes) {
    const away = Math.hypot(Math.max(x - point.x, 0, point.x - x - width), Math.max(y - point.y, 0, point.y - y - height));
    if (away < least) { least = away; nearest = key; }
  }
  let key = nearest;
  while (key !== null && !after.boxes.has(key)) key = key.includes("/") ? key.slice(0, key.lastIndexOf("/")) : null;
  const from = key === null ? undefined : before.boxes.get(key), to = key === null ? undefined : after.boxes.get(key);
  if (!from || !to) return point;
  const ratio = key === nearest ? to.width / from.width : 0;
  const along = (at: number, start: number, length: number, newStart: number, newLength: number) => {
    const part = Math.min(1, Math.max(0, (at - start) / length));
    return newStart + part * newLength + (at - start - part * length) * ratio;
  };
  return { x: along(point.x, from.x, from.width, to.x, to.width), y: along(point.y, from.y, from.height, to.y, to.height) };
}

/** Zooming in this much is worth trying again a level that drew too much. */
const TRY_AGAIN = 1.15;

export interface DetailStore {
  get(): Detail;
  /** Too much is drawn: a level less, until the zoom really changes. */
  crowded(): void;
  subscribe(listener: () => void): () => void;
}

/** The level as the camera moves, outside React like the camera itself. */
export function createDetail(camera: Pick<Camera, "get" | "subscribe">): DetailStore {
  let byZoom = detailAt(camera.get().scale, 1);
  let ceiling: { detail: Detail; scale: number } | null = null;
  const listeners = new Set<() => void>();
  const get = (): Detail => {
    const { scale } = camera.get();
    byZoom = detailAt(scale, byZoom);
    if (ceiling && (byZoom <= ceiling.detail || scale > Math.min(MAX_SCALE, ceiling.scale * TRY_AGAIN))) ceiling = null;
    return ceiling ? ceiling.detail : byZoom;
  };
  return {
    get,
    crowded: () => {
      const now = get();
      if (now === 1) return;
      ceiling = { detail: now - 1 as Detail, scale: camera.get().scale };
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      const leave = camera.subscribe(listener);
      listeners.add(listener);
      return () => { leave(); listeners.delete(listener); };
    },
  };
}
