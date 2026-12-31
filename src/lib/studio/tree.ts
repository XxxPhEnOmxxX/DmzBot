// The reading of the structure as a tree of places (2026-12-27-86): a node that shows in two places is there twice, with
// a key for each and one id.
import { studioItemId, type StudioNode, type StudioPlace, type StudioView } from "../../../shared/studio";

export type Side = "left" | "right";

export interface TreeNode {
  /** The place: the keys of a node's way from the company, `<parent>/<id>`. */
  key: string;
  /** The thing: the same in all its places. */
  id: string;
  kind: string;
  name: string;
  /** The parent's key. */
  parent: string | null;
  /** Keys, in the order they show. */
  children: string[];
  /** From 1, the company's. */
  level: number;
  /** Connections a bot waits for. */
  asks?: number;
  /** Which side of the company it is drawn on; the company has none. */
  side?: Side;
  /** What it is where it is, such as who coordinates a unit. */
  role?: string;
  /** A family that could not be read, which is not the same as an empty one. */
  missing?: true;
  /** How many a family has, while only that came and not what they are. */
  count?: number;
}

export interface StudioTree {
  /** The company's key. */
  root: string;
  /** By key, each one right before its own branch. */
  nodes: ReadonlyMap<string, TreeNode>;
  /** The keys of each id. */
  places: ReadonlyMap<string, readonly string[]>;
}

/** The kinds this tree adds to those of the reading: what a node has, its items grouped by family, and the word that
 * they are not for this person to see. A family's name is its code, for the screen to put in words. */
export const ITEM = "item";
export const FAMILY = "family";
export const WITHHELD = "withheld";
export const isStructure = (kind: string): boolean => kind !== ITEM && kind !== FAMILY && kind !== WITHHELD;

const keyUnder = (parent: string, id: string) => `${parent}/${id.replace(/[%/]/g, encodeURIComponent)}`;
/** The id at the end of a key, from its part of the key. */
export const idUnder = (part: string) => part.replace(/%25|%2F/g, decodeURIComponent);
export const familyId = (holder: string, family: string) => `${FAMILY}:${holder}:${family}`;

export const familyKey = (parent: string, holder: string, family: string) => keyUnder(parent, familyId(holder, family));

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byName = (a: { id: string; name: string }, b: { id: string; name: string }) => collator.compare(a.name, b.name) || byText(a.id, b.id);

interface Entry { id: string; kind: string; name: string; role?: string; side?: Side; order?: number; missing?: true; count?: number; asks?: number }

/** What is right under each node. Every node ends up under the company, whatever is missing or goes round in the places. */
function branches(view: StudioView): Map<string, Entry[]> {
  const nodes = new Map(view.nodes.map((node) => [node.id, node]));
  const under = new Map<string, Map<string, Entry>>();
  const parents = new Map<string, string>();
  const put = ({ node: id, parent, role, side, order }: StudioPlace) => {
    const { kind, name } = nodes.get(id)!, siblings = under.get(parent) ?? new Map<string, Entry>(), known = siblings.get(id);
    siblings.set(id, { id, kind, name, role: known?.role ?? role, side: known?.side ?? side, order: known?.order ?? order });
    under.set(parent, siblings);
    if (!parents.has(id)) parents.set(id, parent);
  };

  const places = view.places.filter(({ node }) => node !== view.root && nodes.has(node))
    .sort((a, b) => byText(a.node, b.node) || byText(a.parent, b.parent) || byText(a.role ?? "\uffff", b.role ?? "\uffff"));
  for (const place of places) put(place.parent === view.root || nodes.has(place.parent) ? place : { ...place, parent: view.root });
  const ids = [...nodes.keys()].filter((id) => id !== view.root).sort(byText);
  for (const id of ids) if (!parents.has(id)) put({ node: id, parent: view.root });

  const reached = new Set<string>();
  const reach = (from: string) => {
    const waiting = [from];
    for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
      if (reached.has(id)) continue;
      reached.add(id);
      waiting.push(...(under.get(id)?.keys() ?? []));
    }
  };
  reach(view.root);
  // Whatever is still out hangs from a ring of parents: one of the ring goes under the company, and brings the rest.
  for (const id of ids) {
    if (reached.has(id)) continue;
    const climbed = new Set<string>();
    let at = id;
    while (!climbed.has(at)) { climbed.add(at); at = parents.get(at)!; }
    put({ node: at, parent: view.root });
    reach(at);
  }

  const last = Number.POSITIVE_INFINITY;
  const sorted = new Map([...under].map(([parent, entries]) => [parent, [...entries.values()].sort((a, b) => {
    const first = a.order ?? last, second = b.order ?? last;
    return first === second ? byName(a, b) : first - second;
  })]));
  for (const [holder, entries] of held(view, nodes)) sorted.set(holder, [...entries, ...(sorted.get(holder) ?? [])]);
  return sorted;
}

/** What a unit or the company may have: only the resources released to it. */
const RELEASED = new Set(["mcp", "app"]);
const allows = (node: StudioNode | undefined, asked: string) => node?.can.some(({ op, allowed }) => op === asked && allowed) === true;
/** `everyPerson`: the reader is told how each person's account is, and so of a channel at least; another is told of their
 * own alone, and whose they are the reading does not say. */
const mayHave = ({ kind, items, can }: StudioNode, family: string, everyPerson: boolean): boolean =>
  (family === "person-channel" ? kind === "person" && everyPerson : kind === "bot" ? !items : RELEASED.has(family) && can.some(({ op, allowed }) => op === "release_resource" && allowed));

/** What every node has, by name: from its items, or from what it says it has while they did not come. */
export const namesIn = (view: StudioView): { id: string; holder: string; family: string; name: string }[] => [
  ...view.items,
  ...view.nodes.flatMap(({ id: holder, has }) => Object.entries(has ?? {}).flatMap(([family, names]) => names.map((one) => {
    const [name, key] = typeof one === "string" ? [one, one] : one;
    return { id: studioItemId(holder, family, key), holder, family, name };
  }))),
];

/** The families of each node, and the items of each family. */
function held(view: StudioView, nodes: ReadonlyMap<string, StudioNode>): Map<string, Entry[]> {
  const families = new Map<string, Set<string>>(), found = new Map<string, Entry[]>();
  // The links are lines, not something a node has.
  const missing = new Set(view.unavailable.filter((family) => family !== "link")), everyPerson = allows(nodes.get(view.root), "new_person");
  for (const node of missing.size ? view.nodes : []) {
    const names = [...missing].filter((family) => mayHave(node, family, everyPerson));
    if (names.length) families.set(node.id, new Set(names));
  }
  for (const { id, holder, family, name } of namesIn(view)) {
    if (!nodes.has(holder)) continue;
    families.set(holder, (families.get(holder) ?? new Set()).add(family));
    const group = familyId(holder, family);
    found.set(group, [...(found.get(group) ?? []), { id, kind: ITEM, name }]);
  }
  const counted = new Map<string, number>();
  for (const { id: holder, counts } of view.nodes) for (const [family, count] of Object.entries(counts ?? {})) {
    families.set(holder, (families.get(holder) ?? new Set()).add(family));
    counted.set(familyId(holder, family), count);
  }
  for (const entries of found.values()) entries.sort(byName);
  for (const [holder, names] of families) found.set(holder, [...names].sort(byText).map((name) => {
    const id = familyId(holder, name), count = counted.get(id);
    return { id, kind: FAMILY, name, ...(missing.has(name) && { missing: true as const }), ...(count !== undefined && { count }) };
  }));
  for (const { id, items } of view.nodes) if (items === "withheld") found.set(id, [{ id: `${WITHHELD}:${id}`, kind: WITHHELD, name: "" }]);
  return found;
}

export function buildTree(view: StudioView): StudioTree {
  const under = branches(view), company = view.nodes.find(({ id }) => id === view.root);
  const nodes = new Map<string, TreeNode>(), places = new Map<string, string[]>();
  const saved = new Map<string, Side>(), weights = new Map<string, number>();

  /** Gives how many things of the structure the branch has, itself included. */
  const add = (entry: Entry, key: string, parent: TreeNode | null, above: ReadonlySet<string>): number => {
    const node: TreeNode = { key, id: entry.id, kind: entry.kind, name: entry.name, parent: parent?.key ?? null, children: [], level: (parent?.level ?? 0) + 1, ...(entry.role !== undefined && { role: entry.role }), ...(entry.missing && { missing: true }), ...(entry.count !== undefined && { count: entry.count }), ...(entry.asks && { asks: entry.asks }) };
    nodes.set(key, node);
    places.set(entry.id, [...(places.get(entry.id) ?? []), key]);
    if (entry.side) saved.set(key, entry.side);
    const path = new Set(above).add(entry.id);
    let weight = isStructure(entry.kind) ? 1 : 0;
    // Where a bot turns to a person, only the person: what is theirs shows in their own place, and counts there.
    for (const child of entry.role === "resource" ? [] : under.get(entry.id) ?? []) {
      if (path.has(child.id)) continue;
      const childKey = keyUnder(key, child.id);
      node.children.push(childKey);
      weight += add(child, childKey, node, path);
    }
    weights.set(key, weight);
    return weight;
  };
  add({ id: view.root, kind: company?.kind ?? view.root, name: company?.name ?? "" }, view.root, null, new Set());

  // By what is in each branch, not by its size on the screen: opening one or coming closer moves nothing across.
  const total: Record<Side, number> = { left: 0, right: 0 };
  const top = nodes.get(view.root)!.children, settle = (key: string, side: Side) => {
    total[side] += weights.get(key)!;
    const waiting = [key];
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
      const node = nodes.get(at)!;
      node.side = side;
      waiting.push(...node.children);
    }
  };
  for (const key of top) if (saved.has(key)) settle(key, saved.get(key)!);
  for (const key of top) if (!saved.has(key)) settle(key, total.left < total.right ? "left" : "right");
  return { root: view.root, nodes, places };
}

/** The bots in each branch, once each however many places they have. */
export function botsUnder(tree: StudioTree): ReadonlyMap<string, ReadonlySet<string>> {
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
