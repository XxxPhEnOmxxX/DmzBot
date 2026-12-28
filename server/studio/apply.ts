// How a change of the Studio is asked for (2026-12-27-85): previewed, applied with the yes of what was shown, and undone.
// The operations come from families, each with its own names, paths and rules; a new one joins by being listed.
// Security: an operation no family declares, or that comes by a path it does not declare, is refused; who may do each is
// its family's to ask, at the moment of applying. An undo asks no yes, so it never gives what whoever undoes could not give
// directly, nor skips what they would have been shown.
import { createHash } from "node:crypto";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { StudioApplied, StudioPreview } from "../../shared/studio.ts";
import { OrgError } from "../identity/org.ts";
import { messengerRefusal } from "../messengers/refusal-lines.ts";
import { may } from "../request-auth.ts";
import type { ServerLineKey } from "../server-lines.ts";
import type { Changes, StoredOperation } from "./changes.ts";
import { MAX_OPERATIONS } from "./limits.ts";
import { LayoutError } from "./layout.ts";
import { ORG_REFUSAL_LINES, OrgSetupError, type OperationPath } from "./operations.ts";
import type { StudioViewer } from "./structure.ts";

type Operation = { op: string };

export interface OperationRules {
  paths: readonly OperationPath[];
  /** What a call may send. */
  input: { safeParse(value: unknown): { success: true; data: Operation } | { success: false } };
  /** It goes alone in its call. */
  alone?: true;
  /** Who gives back what it took away; null for a change that took nothing. Anyone else undoes only their own, while fresh. */
  givenBackBy?(kept: StoredOperation): Permission | null;
}

/** For how long who took something away may take that back without the permission to give it: the notice on the screen
 * stays 10 seconds, and longer under the pointer. */
export const OWN_UNDO_MS = 60_000;

export interface FamilyOutcome extends Omit<StudioPreview, "mark"> {
  /** What takes it back, newest first. */
  undo: StoredOperation[];
  /** What changed, as `org_changes` keeps it; empty when it was already so. */
  kept: StoredOperation[];
  /** What an undo could not put back, in the person's language. */
  notices?: string[];
}

export interface OperationFamily {
  /** By name. One call carries operations of one family. */
  operations: Readonly<Record<string, OperationRules>>;
  /** What the run would do, with nothing kept and nobody told. */
  rehearse(viewer: StudioViewer, operations: readonly Operation[], via: OperationPath): FamilyOutcome | Promise<FamilyOutcome>;
  /** Calls `record` once it holds and, where it can, in the same transaction: a run that throws leaves no change recorded.
   * `by` is the id of the person. */
  run(viewer: StudioViewer, operations: readonly Operation[], record: (outcome: FamilyOutcome) => void, via: OperationPath, by: string): void | Promise<void>;
}

/** A refusal with its code, its words and, when a yes is missing, what there is to say yes to. */
export class StudioRefusal extends Error {
  readonly status: number;
  readonly code: string;
  readonly line: ServerLineKey;
  readonly preview?: StudioPreview;
  constructor(status: number, code: string, line: ServerLineKey, preview?: StudioPreview) {
    super(code);
    this.name = "StudioRefusal";
    this.status = status;
    this.code = code;
    this.line = line;
    this.preview = preview;
  }
}

/** How each refusal of an arrangement is answered: its status and its words. */
export const LAYOUT_REFUSALS = {
  missing: [404, "server.studio.refused.missing"], denied: [403, "server.org.failed.denied"], parent: [409, "server.studio.refused.parent"],
  side: [400, "server.studio.refused.invalid"], fixed: [400, "server.studio.refused.fixed"],
} as const;

/** The refusals the families throw, as one kind; anything else is a failure and goes on as it is. */
function refusalOf(error: unknown): unknown {
  if (error instanceof OrgError) return new StudioRefusal(error.code === "denied" ? 403 : ["missing", "bot", "person"].includes(error.code) ? 404 : 409, error.code, ORG_REFUSAL_LINES[error.code]);
  if (error instanceof OrgSetupError) return new StudioRefusal(error.status, error.code ?? error.line.split(".").at(-1)!, error.line);
  if (error instanceof LayoutError) return new StudioRefusal(LAYOUT_REFUSALS[error.code][0], error.code, LAYOUT_REFUSALS[error.code][1]);
  const channel = messengerRefusal(error);
  if (channel) return new StudioRefusal(channel.status, channel.code, channel.line);
  return error;
}

export interface StudioOperationsDeps {
  families: readonly OperationFamily[];
  changes: Changes;
  /** The version of the structure now. */
  version(): number;
  /** The id of who has this key. */
  personId(person: string): string;
  now?(): number;
}

export function createStudioOperations({ families, changes, version, personId, now = Date.now }: StudioOperationsDeps) {
  const familyOf = (op: string) => families.find((family) => Object.hasOwn(family.operations, op));
  const invalid = () => new StudioRefusal(400, "invalid", "server.studio.refused.invalid");

  /** What a call carries, well formed and of one family. */
  function read(raw: unknown, via: OperationPath): { family: OperationFamily; operations: Operation[] } {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_OPERATIONS) throw invalid();
    const found = raw.map((one: unknown) => {
      const op = (one as { op?: unknown } | null)?.op, family = typeof op === "string" ? familyOf(op) : undefined;
      if (!family) throw invalid();
      const rules = family.operations[op as string]!;
      if (!rules.paths.includes(via)) throw new StudioRefusal(403, "wrong-path", "server.org.failed.denied");
      const parsed = rules.input.safeParse(one);
      if (!parsed.success) throw invalid();
      return { family, rules, operation: parsed.data };
    });
    const { family } = found[0]!;
    if (found.length > 1 && found.some((one) => one.family !== family || one.rules.alone)) throw new StudioRefusal(400, "mixed", "server.studio.refused.mixed");
    return { family, operations: found.map((one) => one.operation) };
  }

  async function look(viewer: StudioViewer, family: OperationFamily, operations: readonly Operation[], via: OperationPath): Promise<StudioPreview> {
    const { lines, shown, confirm, gains, losses, hidden, stays, warnings, undoable, undo } = await family.rehearse(viewer, operations, via);
    const seen = { confirm, lines, shown, gains, losses, hidden, ...(stays ? { stays } : {}), ...(warnings ? { warnings } : {}), undoable: undoable && undo.length > 0 };
    return { mark: createHash("sha256").update(JSON.stringify([operations, seen])).digest("hex"), ...seen };
  }

  const told = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw refusalOf(error);
    }
  };

  return {
    preview: (viewer: StudioViewer, raw: unknown, via: OperationPath = "screen"): Promise<StudioPreview> => told(async () => {
      const { family, operations } = read(raw, via);
      return look(viewer, family, operations, via);
    }),

    /** `mark` is the preview's: the yes to what it showed, and to nothing else. */
    apply: (viewer: StudioViewer, raw: unknown, mark?: string, { via = "screen", botId }: { via?: OperationPath; botId?: string } = {}): Promise<StudioApplied> => told(async () => {
      const { family, operations } = read(raw, via);
      const seen = await look(viewer, family, operations, via);
      if (mark === undefined ? seen.confirm : mark !== seen.mark) {
        throw mark === undefined ? new StudioRefusal(409, "confirm", "server.studio.refused.confirm", seen) : new StudioRefusal(409, "changed", "server.studio.refused.changed", seen);
      }
      const by = personId(viewer.person);
      let applied: StudioApplied = { change: null, undoable: false };
      await family.run(viewer, operations, ({ kept, undo, undoable }) => {
        if (!kept.length) return;
        const back = undoable && undo.length > 0;
        applied = { change: changes.recordChange({ by, via, ...(botId ? { botId } : {}), operations: kept, undo: back ? undo : null, orgVersion: version() }), undoable: back };
      }, via, by);
      return applied;
    }),

    /** While the structure is as the change left it, for whoever may do what undoes it. `notice` is what it could not put
     * back, to be shown in place of a plain "undone". */
    undo: (viewer: StudioViewer, id: string): Promise<{ notice?: string }> => told(async () => {
      const change = changes.find(id);
      if (!change) throw new StudioRefusal(404, "missing", "server.studio.refused.missing");
      const undone = () => new StudioRefusal(409, "undone", "server.studio.refused.undone");
      if (change.undoneAt !== null) throw undone();
      if (!change.undo) throw new StudioRefusal(409, "not-undoable", "server.studio.refused.notUndoable");
      if (change.orgVersion !== version()) throw new StudioRefusal(409, "stale", "server.studio.refused.stale");
      const family = familyOf(change.undo[0]!.op);
      if (!family) throw new StudioRefusal(409, "not-undoable", "server.studio.refused.notUndoable");
      const by = personId(viewer.person), own = change.by === by;
      // Security: somebody else's change asks what doing it directly would, and what that shows was shown to its author alone.
      const seen = own ? null : await family.rehearse(viewer, change.undo, "screen");
      for (const kept of change.operations) {
        const needed = family.operations[kept.op]?.givenBackBy?.(kept);
        if (!needed || may(viewer.auth, needed)) continue;
        if (!own) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
        if (now() - change.at > OWN_UNDO_MS) throw new StudioRefusal(409, "not-undoable", "server.studio.refused.notUndoable");
      }
      if (seen?.confirm && seen.shown.length) throw new StudioRefusal(409, "not-undoable", "server.studio.refused.notUndoable");
      let notice = "";
      await family.run(viewer, change.undo, ({ notices = [] }) => {
        if (!changes.undone(id, by)) throw undone();
        notice = notices.join("\n");
      }, "screen", by);
      return notice ? { notice } : {};
    }),
  };
}
export type StudioOperations = ReturnType<typeof createStudioOperations>;
