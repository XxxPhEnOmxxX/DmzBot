// Which branches of the tree are open: what a first look opens, and what each person opened or closed, kept in this
// browser alone. Only the places' keys are kept, which are ids.
import { STUDIO_ROOT } from "../../../shared/studio";
import type { StudioTree } from "./tree";

/** The company and its units, the nearest first, until `limit` nodes are drawn; one that does not fit stays closed and
 * the next still may open. The company always opens. Nothing else opens by itself. */
export function openedByDefault(tree: StudioTree, limit = 60): ReadonlySet<string> {
  const opened = new Set<string>(), waiting = [tree.root];
  let drawn = 1;
  for (const key of waiting) {
    const { kind, children } = tree.nodes.get(key)!;
    if (key !== tree.root && ((kind !== "unit" && kind !== STUDIO_ROOT) || drawn + children.length > limit)) continue;
    if (!children.length) continue;
    opened.add(key);
    drawn += children.length;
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
