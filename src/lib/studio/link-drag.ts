// Pulling a line from one node to another (2026-12-27-88). The server says where it may land; this only reads it on
// the map, and keeps the terms of the link that is being asked for.
import { api } from "@/state/api";
import type { StudioLinkTarget } from "../../../shared/studio-link-targets";
import type { Box, StudioLayout } from "./layout";
import type { StudioTree } from "./tree";

export type LinkOperation = NonNullable<StudioLinkTarget["operation"]> & {
  can?: ("ask" | "work" | "notify")[];
  rounds?: number;
  days?: number;
  allBots?: boolean;
  bothWays?: boolean;
};
export type LinkTerms = Pick<LinkOperation, "can" | "rounds" | "days" | "allBots" | "bothWays">;

/** Null where they could not be read. */
export async function fetchLinkTargets(from: string): Promise<StudioLinkTarget[] | null> {
  try {
    return (await api<{ targets: StudioLinkTarget[] }>(`/api/studio/link-targets?from=${encodeURIComponent(from)}`)).targets;
  } catch {
    return null;
  }
}

export function withTerms(operation: LinkOperation, terms: LinkTerms): LinkOperation {
  const next = { ...operation, ...terms };
  for (const key of ["can", "rounds", "days", "allBots", "bothWays"] as const) if (next[key] === undefined || next[key] === false) delete next[key];
  return next;
}

/** The places that stay lit: where the line leaves, where it may land, and the way to each. `targets` null: still asked for. */
export function litForLinking(tree: StudioTree, from: string, targets: readonly Pick<StudioLinkTarget, "node" | "allowed">[] | null): ReadonlySet<string> {
  const lit = new Set<string>();
  const light = (key: string | null) => {
    for (let at = key; at !== null && !lit.has(at); at = tree.nodes.get(at)!.parent) lit.add(at);
  };
  light(from);
  for (const { node, allowed } of targets ?? []) if (allowed) for (const key of tree.places.get(node) ?? []) light(key);
  return lit;
}

const holds = ({ x, y, width, height }: Box, at: { x: number; y: number }) => at.x >= x && at.x <= x + width && at.y >= y && at.y <= y + height;

export function nodeUnder({ boxes }: Pick<StudioLayout, "boxes">, at: { x: number; y: number }): string | null {
  for (const [key, box] of boxes) if (holds(box, at)) return key;
  return null;
}
