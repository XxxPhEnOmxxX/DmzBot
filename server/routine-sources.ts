// The phone an outside event brought, kept for the run it opened (spec 2026-12-27-97, section 2): a webhook's or a
// connected app's event is otherwise only text in the prompt, where nothing proves a number.
// Security invariants: it is someone else's data, so only the value at the path the mandate declares is kept, only while
// the run is open, and never on the run itself, which clients read.
import type { BatchEvent } from "./event-channels/batches.ts";
import type { RoutineRun } from "./routines.ts";

export type SourcesSaved = Record<string, BatchEvent[]>;

const OPEN: ReadonlySet<RoutineRun["status"]> = new Set(["queued", "running", "waiting"]);
const PHONE_MAX = 40;

/** The text or number at this path of keys, or null: objects alone are walked, never a list. */
function at(data: unknown, path: string): string | number | null {
  const keys = path.split(".");
  let value = data;
  for (const key of keys) {
    if (typeof value !== "object" || value === null || Array.isArray(value) || !Object.hasOwn(value, key)) return null;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === "number" || (typeof value === "string" && value.length <= PHONE_MAX) ? value : null;
}

export class RoutineSources {
  private held = new Map<string, BatchEvent[]>();

  /** Keeps what this event has at the path; what it returns takes it out again. */
  add(run: string, path: string | undefined, data: unknown): () => void {
    const value = path === undefined || path.split(".").length > 5 ? null : at(data, path);
    if (value === null) return () => {};
    const before = this.held.get(run);
    this.held.set(run, [...(before ?? []), { type: null, at: null, outside: true, fields: [{ name: path!, value }] }]);
    return () => { if (before) this.held.set(run, before); else this.held.delete(run); };
  }

  /** What an open run was told about; null once it ended. */
  of(run: Pick<RoutineRun, "id" | "status"> | undefined): BatchEvent[] | null {
    return run && OPEN.has(run.status) ? [...(this.held.get(run.id) ?? [])] : null;
  }

  /** The part of routines.json: the open runs' alone. */
  saved(runs: readonly RoutineRun[]): { runSources?: SourcesSaved } {
    const kept = runs.flatMap((run) => (OPEN.has(run.status) && this.held.has(run.id) ? [[run.id, this.held.get(run.id)!] as const] : []));
    return kept.length ? { runSources: Object.fromEntries(kept) } : {};
  }

  /** After a write that landed: what ended is forgotten. A write that failed forgets nothing. */
  prune(runs: readonly RoutineRun[]): void {
    const open = new Set(runs.filter((run) => OPEN.has(run.status)).map((run) => run.id));
    for (const id of this.held.keys()) if (!open.has(id)) this.held.delete(id);
  }

  load(saved: unknown): void {
    const rows = typeof saved === "object" && saved !== null ? Object.entries(saved) : [];
    this.held = new Map(rows.filter((row): row is [string, BatchEvent[]] => Array.isArray(row[1])));
  }
}
