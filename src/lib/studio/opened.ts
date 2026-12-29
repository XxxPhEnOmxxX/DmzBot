// Which branches of the tree are open: what a first look opens, and what each person opened or closed, kept in this
// browser alone. Only the places' keys are kept, which are ids.
import { STUDIO_ROOT } from "../../../shared/studio";
import { FAMILY, idUnder, type StudioTree } from "./tree";

/** The company and its units, the nearest first, until `limit` nodes are drawn; one that does not fit stays closed and
 * the next still may open. The company always opens, and so does the way to the bots of `own`, the node of the person who
 * looks: in the nearest of its places, and before the room is given to others. Nothing else opens by itself. */
export function openedByDefault(tree: StudioTree, limit = 60, own?: string): ReadonlySet<string> {
  const opened = new Set<string>(), waiting = [tree.root], way = new Set<string>();
  const mine = (own === undefined ? [] : tree.places.get(own) ?? []).map((key) => tree.nodes.get(key)!).filter(({ children }) => children.length);
  const nearest = mine.length ? mine.reduce((one, other) => (other.level < one.level ? other : one)) : undefined;
  for (let at = nearest?.key ?? null; at !== null; at = tree.nodes.get(at)!.parent) way.add(at);
  let drawn = 1;
  for (const key of way) drawn += tree.nodes.get(key)!.children.length;
  for (const key of waiting) {
    const { kind, children } = tree.nodes.get(key)!;
    if (key !== tree.root && !way.has(key) && ((kind !== "unit" && kind !== STUDIO_ROOT) || drawn + children.length > limit)) continue;
    if (!children.length) continue;
    opened.add(key);
    if (!way.has(key)) drawn += children.length;
    waiting.push(...children);
  }
  return opened;
}

/** By key: true for a branch the person opened, false for one they closed. */
export type OpenedChoice = ReadonlyMap<string, boolean>;
export interface OpenedScope { environment: string; person: string }

export function openedWith(opened: ReadonlySet<string>, choice: OpenedChoice): ReadonlySet<string> {
  const all = new Set(opened);
  for (const [key, open] of choice) if (open) all.add(key); else all.delete(key);
  return all;
}

/** The bots and the people with a family open, by id: the only ones whose items are drawn. One that is open itself shows its families,
 * for which the names are enough. */
export function openBots(choice: OpenedChoice): ReadonlySet<string> {
  const bots = new Set<string>();
  for (const [key, open] of choice) {
    const [holder, family] = key.split("/").slice(-2);
    if (open && family?.startsWith(`${FAMILY}:`) && /^(?:bot|person):/.test(holder!)) bots.add(idUnder(holder!));
  }
  return bots;
}

const keptAt = ({ environment, person }: OpenedScope) => `dmz-studio-opened:${JSON.stringify([environment, person])}`;
const keys = (value: unknown): value is string[] => Array.isArray(value) && value.every((key) => typeof key === "string");

export function loadOpened(scope: OpenedScope): OpenedChoice {
  try {
    const kept = JSON.parse(localStorage.getItem(keptAt(scope)) ?? "{}") as { open?: unknown; closed?: unknown };
    if (!keys(kept.open) || !keys(kept.closed)) return new Map();
    return new Map([...kept.open.map((key) => [key, true] as const), ...kept.closed.map((key) => [key, false] as const)]);
  } catch { return new Map(); }
}

export function saveOpened(scope: OpenedScope, choice: OpenedChoice): void {
  const which = (open: boolean) => [...choice].filter(([, one]) => one === open).map(([key]) => key);
  try {
    if (choice.size) localStorage.setItem(keptAt(scope), JSON.stringify({ open: which(true), closed: which(false) }));
    else localStorage.removeItem(keptAt(scope));
  } catch {}
}
