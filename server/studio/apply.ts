// How a change of the Studio is asked for (2026-12-27-85): previewed, applied with the yes of what was shown, and undone.
// The operations come from families, each with its own names, paths and rules; a new one joins by being listed.
// Security: an operation no family declares, or that comes by a path it does not declare, is refused; who may do each is
// its family's to ask, at the moment of applying. What was looked at is only what was shown: who asks, the state and the yes
// are asked again where it is written, with nothing awaited in between. An undo asks no yes, so it never gives what whoever undoes could not give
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

/** What a run asks of who called it. */
export interface RunHooks {
  /** With what it is about to do, before anything is written and with nothing awaited until it is: in the same transaction
   * where there is one. It throws when that is not what was said yes to. */
  expect(outcome: FamilyOutcome): void;
  /** Once it holds and, where it can, in the same transaction: a run that throws leaves no change recorded. */
  record(outcome: FamilyOutcome): void;
}

export interface OperationFamily {
  /** By name. One call carries operations of one family. */
  operations: Readonly<Record<string, OperationRules>>;
  /** What the run would do, with nothing kept and nobody told. */
  rehearse(viewer: StudioViewer, operations: readonly Operation[], via: OperationPath): FamilyOutcome | Promise<FamilyOutcome>;
  /** Of operations that were rehearsed, it waits for nothing before it writes. `by` is the id of the person. */
  run(viewer: StudioViewer, operations: readonly Operation[], hooks: RunHooks, via: OperationPath, by: string): void | Promise<void>;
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
  /** Who asked, with what they may do and see at this moment; null once they may do nothing here. */
  asNow(viewer: StudioViewer): StudioViewer | null;
  now?(): number;
}

export function createStudioOperations({ families, changes, version, personId, asNow, now = Date.now }: StudioOperationsDeps) {
  const names = families.flatMap((family) => Object.keys(family.operations)), twice = names.find((op, at) => names.indexOf(op) !== at);
  // A kept change says its operation by name alone, and its undo is found by it.
  if (twice) throw new Error(`two families of operations declare ${twice}`);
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

  function previewOf(operations: readonly Operation[], { lines, shown, confirm, gains, losses, hidden, stays, warnings, undoable, undo }: FamilyOutcome): StudioPreview {
    const seen = { confirm, lines, shown, gains, losses, hidden, ...(stays ? { stays } : {}), ...(warnings ? { warnings } : {}), undoable: undoable && undo.length > 0 };
    // Its lines name the groups; the id of one made in this call is another each time it runs.
    return { mark: createHash("sha256").update(JSON.stringify([operations, { ...seen, warnings: warnings?.map(({ code }) => code) }])).digest("hex"), ...seen };
  }

  const present = (viewer: StudioViewer): StudioViewer => {
    const who = asNow(viewer);
    if (!who) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
    return who;
  };

  const undone = () => new StudioRefusal(409, "undone", "server.studio.refused.undone");
  const notUndoable = () => new StudioRefusal(409, "not-undoable", "server.studio.refused.notUndoable");
  /** The change, while it may still be taken back. */
  function undoableNow(id: string) {
    const change = changes.find(id);
    if (!change) throw new StudioRefusal(404, "missing", "server.studio.refused.missing");
    if (change.undoneAt !== null) throw undone();
    const family = change.undo && familyOf(change.undo[0]!.op);
    if (!change.undo || !family) throw notUndoable();
    if (change.orgVersion !== version()) throw new StudioRefusal(409, "stale", "server.studio.refused.stale");
    return { change, undo: change.undo, family };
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
      return previewOf(operations, await family.rehearse(viewer, operations, via));
    }),

    /** `mark` is the preview's: the yes to what it showed, and to nothing else. */
    apply: (viewer: StudioViewer, raw: unknown, mark?: string, { via = "screen", botId }: { via?: OperationPath; botId?: string } = {}): Promise<StudioApplied> => told(async () => {
      const { family, operations } = read(raw, via);
      const expect = (outcome: FamilyOutcome): void => {
        const seen = previewOf(operations, outcome);
        if (mark === undefined && seen.confirm) throw new StudioRefusal(409, "confirm", "server.studio.refused.confirm", seen);
        if (mark !== undefined && mark !== seen.mark) throw new StudioRefusal(409, "changed", "server.studio.refused.changed", seen);
      };
      expect(await family.rehearse(viewer, operations, via));
      const who = present(viewer), by = personId(who.person);
      let applied: StudioApplied = { change: null, undoable: false };
      await family.run(who, operations, {
        expect,
        record({ kept, undo, undoable }) {
          if (!kept.length) return;
          const back = undoable && undo.length > 0;
          applied = { change: changes.recordChange({ by, via, ...(botId ? { botId } : {}), operations: kept, undo: back ? undo : null, orgVersion: version() }), undoable: back };
        },
      }, via, by);
      return applied;
    }),

    /** While the structure is as the change left it, for whoever may do what undoes it. `notice` is what it could not put
     * back, to be shown in place of a plain "undone". */
    undo: (viewer: StudioViewer, id: string): Promise<{ notice?: string }> => told(async () => {
      const { change, undo, family } = undoableNow(id);
      // What it waits for is waited for here; what it finds is asked again below, where it is written.
      await family.rehearse(viewer, undo, "screen");
      undoableNow(id);
      const who = present(viewer), by = personId(who.person), own = change.by === by;
      for (const kept of change.operations) {
        const needed = family.operations[kept.op]?.givenBackBy?.(kept);
        if (!needed || may(who.auth, needed)) continue;
        if (!own) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
        if (now() - change.at > OWN_UNDO_MS) throw notUndoable();
      }
      let notice = "";
      await family.run(who, undo, {
        // Security: somebody else's change asks what doing it directly would, and what that shows was shown to its author alone.
        expect({ confirm, shown }) { if (!own && confirm && shown.length) throw notUndoable(); },
        record({ notices = [] }) {
          if (!changes.undone(id, by)) throw undone();
          notice = notices.join("\n");
        },
      }, "screen", by);
      return notice ? { notice } : {};
    }),
  };
}
export type StudioOperations = ReturnType<typeof createStudioOperations>;
