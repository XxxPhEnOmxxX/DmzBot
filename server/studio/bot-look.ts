// What a bot is told of the structure (2026-12-27-91): the Studio's own reading, cut to what was asked for. Security
// invariant: what it says stays in the conversation, so it says only what every reader of that conversation sees on the
// Studio (thread-readers.ts), while what may be done is always of the person who asks.
import type { StudioAction, StudioItem, StudioNode, StudioOrigin, StudioView } from "../../shared/studio.ts";
import { foldAccents } from "../fold-accents.ts";
import { botToolFor, type StudioScreen } from "./bot-tools.ts";
import type { StudioViewer } from "./structure.ts";

export const MAX_LOOKED = 30;

/** The tool that does it, or where on the Studio the person does. */
export type LookedAction = { op: string } & ({ tool: string; only?: "narrows" } | { where: StudioScreen });
export interface LookedItem { id: string; family: string; name: string; state?: string; origin: StudioOrigin; can: LookedAction[] }
/** `in`: the group, or what else it is under. */
export interface Candidate { id: string; kind: string; name: string; in: { id: string; name: string }[] }
export interface LookedNode extends Candidate { state?: string; can: LookedAction[]; items?: LookedItem[] | "withheld" }
/** `more`: how many were left out; `unread`: the families that could not be read. */
export interface BotLook { nodes: LookedNode[]; more: number; unread: string[] }

const plain = (text: string) => foldAccents(text).toLocaleLowerCase().replace(/\s+/g, " ").trim();

const actions = (kind: string, can: readonly StudioAction[]): LookedAction[] => can.flatMap(({ op, allowed }): LookedAction[] => {
  const by = allowed ? botToolFor(kind, op) : null;
  if (!by) return [];
  return ["none" in by ? { op, where: by.where } : { op, ...by }];
});

/** Reads a view by node: what each is under, and what each has. */
function indexed({ nodes, places, items }: StudioView) {
  const byId = new Map(nodes.map((node) => [node.id, node])), under = new Map<string, Map<string, StudioNode>>(), had = new Map<string, StudioItem[]>();
  for (const { node, parent } of places) {
    const above = byId.get(parent);
    if (above) under.set(node, (under.get(node) ?? new Map()).set(parent, above));
  }
  for (const item of items) had.set(item.holder, [...had.get(item.holder) ?? [], item]);
  const above = (id: string) => [...under.get(id)?.values() ?? []];
  const candidate = ({ id, kind, name }: StudioNode): Candidate => ({ id, kind, name, in: above(id).map((one) => ({ id: one.id, name: one.name })) });
  return { above, candidate, had };
}

/** The nodes a text asks for: by id, a node's or of something it has, or by words, all of them in its name or in the name of
 * what it is under. */
export function found(view: StudioView, query: string): StudioNode[] {
  const parts = query.split(/[,\n]/).map((part) => part.trim()).filter(Boolean);
  const nodes = new Set(view.nodes.map(({ id }) => id)), holders = new Map(view.items.map(({ id, holder }) => [id, holder]));
  const idOf = (text: string) => (nodes.has(text) ? text : holders.get(text));
  const ids = new Set<string>(), words: string[][] = [];
  for (const part of parts) {
    const id = idOf(part);
    if (id !== undefined) { ids.add(id); continue; }
    const rest = part.split(/\s+/).filter((word) => { const one = idOf(word); if (one !== undefined) ids.add(one); return one === undefined; });
    if (rest.length) words.push(rest.map(plain));
  }
  const { above } = indexed(view);
  return view.nodes.filter((node) => {
    if (ids.has(node.id)) return true;
    if (!words.length) return false;
    const text = plain([node.name, ...above(node.id).map(({ name }) => name)].join(" "));
    return words.some((all) => all.every((word) => text.includes(word)));
  });
}

export function lookFor(view: StudioView, query: string): BotLook {
  const all = found(view, query), { candidate, had } = indexed(view);
  const looked = all.slice(0, MAX_LOOKED).map((node): LookedNode => {
    const items = node.items === "withheld" ? "withheld" as const
      : had.get(node.id)?.map(({ id, family, name, state, origin, can }): LookedItem => ({ id, family, name, ...(state ? { state } : {}), origin, can: actions(node.kind, can) }));
    return { ...candidate(node), ...(node.state ? { state: node.state } : {}), can: actions(node.kind, node.can), ...(items ? { items } : {}) };
  });
  return { nodes: looked, more: all.length - looked.length, unread: view.unavailable };
}

/** What a name may be, for the person to say which: the ones of that very name, or else those whose name has it. */
export function candidates(view: StudioView, name: string): Candidate[] {
  const asked = plain(name);
  if (!asked) return [];
  const same = view.nodes.filter((node) => plain(node.name) === asked), { candidate } = indexed(view);
  return (same.length ? same : view.nodes.filter((node) => plain(node.name).includes(asked))).slice(0, MAX_LOOKED).map(candidate);
}

/** `outside`: the bots in no group the reader sees. */
export function summary(view: StudioView): { groups: { id: string; name: string; bots: number }[]; outside: number } {
  const { above } = indexed(view), bots = view.nodes.filter(({ kind }) => kind === "bot"), inside = new Map<string, number>();
  let outside = 0;
  for (const { id } of bots) {
    const groups = above(id).filter(({ kind }) => kind === "unit");
    if (!groups.length) outside++;
    for (const group of groups) inside.set(group.id, (inside.get(group.id) ?? 0) + 1);
  }
  return { groups: view.nodes.filter(({ kind }) => kind === "unit").map(({ id, name }) => ({ id, name, bots: inside.get(id) ?? 0 })), outside };
}

/** What the first of these readers sees and all the others see too. The actions are the first one's: the person's who asks. */
export function sharedView([mine, ...others]: readonly StudioView[]): StudioView {
  if (!mine) throw new Error("nobody's reading to share");
  if (!others.length) return mine;
  const nodesOf = others.map(({ nodes }) => new Map(nodes.map((node) => [node.id, node]))), itemsOf = others.map(({ items }) => new Map(items.map((item) => [item.id, item])));
  const placesOf = others.map(({ places }) => new Set(places.map(({ node, parent }) => JSON.stringify([node, parent])))), linksOf = others.map(({ links }) => new Set(links.map(({ id }) => id)));
  /** Each one's own, or null when somebody has it not. */
  const all = <T>(maps: readonly Map<string, T>[], id: string): T[] | null => { const each = maps.map((map) => map.get(id)); return each.includes(undefined) ? null : each as T[]; };
  const nodes = mine.nodes.flatMap(({ state, warnings, items, has: _has, ...node }): StudioNode[] => {
    const theirs = all(nodesOf, node.id);
    if (!theirs || theirs.some(({ name }) => name !== node.name)) return [];
    return [{
      ...node, ...(state !== undefined && theirs.every((one) => one.state === state) ? { state } : {}),
      ...(warnings && theirs.every((one) => JSON.stringify(one.warnings) === JSON.stringify(warnings)) ? { warnings } : {}),
      ...(items === "withheld" || theirs.some((one) => one.items === "withheld") ? { items: "withheld" as const } : {}),
    }];
  });
  const present = new Set(nodes.map(({ id }) => id)), links = mine.links.filter(({ id, from, to }) => linksOf.every((ids) => ids.has(id)) && present.has(from) && present.has(to));
  const holders = new Set([...present, ...links.map(({ id }) => id)]);
  const items = mine.items.flatMap(({ state, origin, ...item }): StudioItem[] => {
    const theirs = holders.has(item.holder) ? all(itemsOf, item.id) : null;
    if (!theirs || theirs.some((one) => one.name !== item.name)) return [];
    const { from, ...came } = origin, told = from !== undefined && present.has(from) && theirs.every((one) => one.origin.from === from);
    return [{ ...item, ...(state !== undefined && theirs.every((one) => one.state === state) ? { state } : {}), origin: told ? origin : came }];
  });
  return {
    ...mine, nodes, items, links, places: mine.places.filter((place) => present.has(place.node) && present.has(place.parent) && placesOf.every((places) => places.has(JSON.stringify([place.node, place.parent])))),
    unavailable: [...new Set([mine, ...others].flatMap(({ unavailable }) => unavailable))].sort(),
  };
}

/** Who asks, seeing only the bots every reader sees: a change that reaches another is then refused or said to be hidden. */
export function sharedViewer(viewer: StudioViewer, readers: readonly StudioViewer[]): StudioViewer {
  const visible = Object.create(viewer.visible, { bot: { value: (id: string) => viewer.visible.bot(id) && readers.every((one) => one.visible.bot(id)) } }) as StudioViewer["visible"];
  return { ...viewer, visible };
}
