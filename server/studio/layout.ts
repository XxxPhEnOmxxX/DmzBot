// Where the nodes of the Studio were arranged, one arrangement for the whole organisation (2026-12-27-85). The only module
// that opens `org_layout`. It is not structure: it gives no access and does not move `org_version`, so an undo that waits
// still holds. A row counts only while the node is under the parent it was arranged in.
import type { DatabaseSync } from "node:sqlite";

import { STUDIO_ROOT, type StudioPlace, type StudioView } from "../../shared/studio.ts";
import { withTransaction } from "../identity/db.ts";
import { studioChanged } from "./live.ts";

export type Side = "left" | "right";
export interface Placed { parent: string; side?: Side; rank: number; by: string; at: number }
/** `after` is the sibling it goes right after, or null to go first. `side` unsaid stays as it is; null takes it off. */
export interface ArrangeRequest { node: string; parent: string; after: string | null; side?: Side | null }

type Nodes = readonly Pick<StudioView["nodes"][number], "id" | "name" | "can">[];
/** Who arranges: the id of the person, and the tree as they read it now (`readStructure`). */
export interface LayoutActor { by: string; nodes: Nodes; places: readonly StudioPlace[] }

export type LayoutRefusal = "missing" | "denied" | "parent" | "side" | "fixed";
const REFUSALS: Record<LayoutRefusal, string> = {
  missing: "there is no such node here",
  denied: "you do not arrange this branch",
  parent: "the node is not under that parent",
  side: "only the company's own children have a side",
  fixed: "this kind of node is not arranged",
};

export class LayoutError extends Error {
  readonly code: LayoutRefusal;
  /** They arrange there, and only the sibling it would go after is not there, or is not theirs to see. */
  readonly gone: boolean;
  constructor(code: LayoutRefusal, { gone = false }: { gone?: boolean } = {}) {
    super(REFUSALS[code]);
    this.name = "LayoutError";
    this.code = code;
    this.gone = gone;
  }
}

export function createLayout(db: DatabaseSync, now: () => number = Date.now) {
  const read = (): ReadonlyMap<string, Placed> => new Map(db.prepare('SELECT node, parent, side, rank, "by", at FROM org_layout ORDER BY rank, node').all().map((row) => [
    String(row.node),
    { parent: String(row.parent), ...(row.side === null ? {} : { side: row.side as Side }), rank: Number(row.rank), by: String(row.by), at: Number(row.at) },
  ]));

  /** Arranged ones first, in their order; the others after them, by name. */
  const sorter = (rows: ReadonlyMap<string, Placed>, nodes: Nodes) => {
    const names = new Map(nodes.map((node) => [node.id, node.name]));
    const rank = (place: StudioPlace) => { const row = rows.get(place.node); return row?.parent === place.parent ? row.rank : Infinity; };
    return (a: StudioPlace, b: StudioPlace): number => {
      const [first, second] = [rank(a), rank(b)];
      if (first !== second) return first < second ? -1 : 1;
      return (names.get(a.node) ?? "").localeCompare(names.get(b.node) ?? "") || (a.node < b.node ? -1 : Number(a.node > b.node));
    };
  };

  /** Security invariant: what the actor does not read is answered like what does not exist. Whether they may is asked of
   * the parent, since the order is of its children: who answers for a group arranges inside it, not the group itself. */
  function plan(actor: LayoutActor, { node, parent, after, side }: ArrangeRequest) {
    const nodes = new Map(actor.nodes.map((one) => [one.id, one]));
    const arranges = (id: string) => nodes.get(id)?.can.find((one) => one.op === "arrange");
    if (!nodes.has(node) || !nodes.has(parent)) throw new LayoutError("missing");
    if (!arranges(node)) throw new LayoutError("fixed");
    if (!arranges(parent)?.allowed) throw new LayoutError("denied");
    if (!actor.places.some((place) => place.node === node && place.parent === parent)) throw new LayoutError("parent");
    if (side && parent !== STUDIO_ROOT) throw new LayoutError("side");

    const rows = read();
    const parentOf = new Map(actor.places.filter((place) => arranges(place.node)).map((place) => [place.node, place.parent]));
    // Every sibling with a row, also one the actor does not read, then the ones they read that nobody arranged.
    const kept = [...rows].filter(([id, row]) => row.parent === parent && (parentOf.get(id) ?? parent) === parent).map(([id]) => id);
    const fresh = actor.places.filter((place) => place.parent === parent && arranges(place.node) && !kept.includes(place.node)).sort(sorter(rows, actor.nodes)).map((place) => place.node);
    const order = [...kept, ...fresh].filter((id) => id !== node);
    // Not naming a row the actor cannot read: `after` must be among the places they were given.
    const at = after === null ? 0 : parentOf.get(after) === parent ? order.indexOf(after) + 1 : 0;
    if (after !== null && at === 0) throw new LayoutError("missing", { gone: true });
    order.splice(at, 0, node);
    return { rows, order, last: order.findLastIndex((id) => id === node || kept.includes(id)) };
  }

  return {
    read,

    /** Where a node was put: its parent, its side and the sibling before it, seen or not. Null when nobody arranged it. */
    placeOf(node: string): { parent: string; side: Side | null; after: string | null } | null {
      const rows = read(), row = rows.get(node);
      if (!row) return null;
      const beside = [...rows].filter(([, one]) => one.parent === row.parent).map(([id]) => id);
      return { parent: row.parent, side: row.side ?? null, after: beside[beside.indexOf(node) - 1] ?? null };
    },

    /** The places with their order and side. The order is counted among these places alone: a hidden sibling leaves no gap. */
    ordered(places: readonly StudioPlace[], nodes: Nodes): StudioPlace[] {
      const rows = read(), next = new Map<string, number>();
      return [...places].sort(sorter(rows, nodes)).map((place) => {
        const order = next.get(place.parent) ?? 0, row = rows.get(place.node);
        next.set(place.parent, order + 1);
        const side = place.parent === STUDIO_ROOT && row?.parent === STUDIO_ROOT ? row.side : undefined;
        return { ...place, order, ...(side ? { side } : {}) };
      });
    },

    check: (actor: LayoutActor, request: ArrangeRequest): void => void plan(actor, request),

    arrange(actor: LayoutActor, request: ArrangeRequest): void {
      const { node, parent, side } = request;
      withTransaction(db, () => {
        const { rows, order, last } = plan(actor, request);
        const move = db.prepare("UPDATE org_layout SET rank = ? WHERE node = ?");
        const write = db.prepare(`INSERT INTO org_layout (node, parent, side, rank, "by", at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (node) DO UPDATE SET parent = excluded.parent, side = excluded.side, rank = excluded.rank, "by" = excluded."by", at = excluded.at`);
        // What comes after the last arranged one stays unarranged: a node that arrives later joins those, by name.
        for (const [rank, id] of order.slice(0, last + 1).entries()) {
          const row = rows.get(id), here = row?.parent === parent, before = here ? row.side ?? null : null;
          if (id !== node && here) { if (row.rank !== rank) move.run(rank, id); }
          else write.run(id, parent, id === node && side !== undefined ? side : before, rank, actor.by, now());
        }
      });
      studioChanged();
    },
  };
}
export type Layout = ReturnType<typeof createLayout>;
