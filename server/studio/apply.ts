// How a change of the Studio is asked for (2026-12-27-85): previewed, applied with the yes of what was shown, and undone.
// The operations come from families, each with its own names, paths and rules; a new one joins by being listed.
// Security: an operation no family declares, or that comes by a path it does not declare, is refused; who may do each is
// its family's to ask, at the moment of applying. What was looked at is only what was shown: who asks, the state and the yes
// are asked again where it is written, with nothing awaited in between. An undo asks the yes like any change, but of the
// author right after it, and never gives what whoever undoes could not give directly.
import { createHash } from "node:crypto";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { StudioApplied, StudioPreview } from "../../shared/studio.ts";
import { OrgError } from "../identity/org.ts";
import { messengerRefusal } from "../messengers/refusal-lines.ts";
import { may } from "../request-auth.ts";
import type { ServerLineKey } from "../server-lines.ts";
import type { Change, Changes, StoredOperation } from "./changes.ts";
import { MAX_OPERATIONS } from "./limits.ts";
import { LayoutError } from "./layout.ts";
import { ORG_REFUSAL_LINES, OrgSetupError, type OperationPath } from "./operations.ts";
import type { StudioViewer } from "./structure.ts";
import { changedSince, sinceLine, touchedBy, type Touches } from "./touched.ts";

type Operation = { op: string };

export interface OperationRules {
  paths: readonly OperationPath[];
  /** What a call may send. */
  input: { safeParse(value: unknown): { success: true; data: Operation } | { success: false } };
  /** It goes alone in its call. */
  alone?: true;
  /** The facts it touches, by key (touched.ts), read from what was kept of it: what an undo compares. */
  touches: Touches;
  /** Who gives back what it took away; null for a change that took nothing. Anyone else undoes only their own, while fresh. */
  givenBackBy?(kept: StoredOperation): Permission | null;
}

/** For how long the author's own undo goes straight, with no yes and without the permission to give back what they took:
 * the notice on the screen stays 10 seconds, and longer under the pointer. */
export const OWN_UNDO_MS = 60_000;

export interface FamilyOutcome extends Omit<StudioPreview, "mark"> {
  /** What takes it back, newest first. */
  undo: StoredOperation[];
  /** What changed, as `org_changes` keeps it; empty when it was already so. */
  kept: StoredOperation[];
  /** What is told once it is done, in the person's language: what an undo could not put back, or a limit that was opened. */
  notices?: string[];
}

/** What a run asks of who called it. */
export interface RunHooks {
  /** With what it is about to do, before anything is written and with nothing awaited until it is: in the same transaction
   * where there is one. It throws when that is not what was said yes to. */
  expect(outcome: FamilyOutcome): void;
  /** Once it holds and, where it can, in the same transaction: a run that throws leaves no change recorded. */
  record(outcome: FamilyOutcome): void;
  /** Its author puts back what they just did, which asks no permission to give (host/bot-floor.ts). */
  back?: boolean;
}

/** A new family joins here, and says in bot-tools.ts by which tool a bot does each of its operations. */
export type FamilyName = "groups" | "arrange" | "resources" | "choices" | "connections" | "agent-links" | "channels" | "messenger-groups" | "event-channels" | "triggers" | "audience";
/** `notice`: what is left for the person to do, in their language, found only once it was done. */
type RunEnd = void | { notice: string };

export interface OperationFamily {
  name: FamilyName;
  /** By name. One call carries operations of one family. */
  operations: Readonly<Record<string, OperationRules>>;
  /** What a fact its operations touch is now, by id and never a text; within a run, as the run leaves it. */
  valueOf(key: string, viewer: StudioViewer): unknown;
  /** What the run would do, with nothing kept and nobody told. */
  rehearse(viewer: StudioViewer, operations: readonly Operation[], via: OperationPath): FamilyOutcome | Promise<FamilyOutcome>;
  /** Of operations that were rehearsed, it waits for nothing before it writes. `by` is the id of the person. */
  run(viewer: StudioViewer, operations: readonly Operation[], hooks: RunHooks, via: OperationPath, by: string): RunEnd | Promise<RunEnd>;
}

/** How the operation comes. `readOutside`: the bot's conversation holds content from outside (ADR 0022). */
export interface AskedBy { via: OperationPath; readOutside?: boolean }
/** Security invariant (P2 of 2026-12-27-91): what a bot changes where words from outside are waits for the person's yes,
 * whatever it is. Every tool that changes the structure asks here. */
export const asksYes = (outcome: { confirm: boolean }, { via, readOutside = false }: AskedBy): boolean => outcome.confirm || (via === "bot" && readOutside);

/** A refusal with its code, its words and, when a yes is missing, what there is to say yes to. */
export class StudioRefusal extends Error {
  readonly status: number;
  readonly code: string;
  readonly line: ServerLineKey;
  readonly preview?: StudioPreview;
  /** What fills the names in `line`. */
  readonly params?: Record<string, string>;
  constructor(status: number, code: string, line: ServerLineKey, preview?: StudioPreview, params?: Record<string, string>) {
    super(code);
    this.name = "StudioRefusal";
    this.status = status;
    this.code = code;
    this.line = line;
    this.preview = preview;
    this.params = params;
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
  /** A node's name, as this person's reading of the structure has it; null for one that is not in it. */
  nodeName(viewer: StudioViewer, node: string): string | null;
  /** Who asked, with what they may do and see at this moment; null once they may do nothing here. */
  asNow(viewer: StudioViewer): StudioViewer | null;
  now?(): number;
}

export function createStudioOperations({ families, changes, version, personId, nodeName, asNow, now = Date.now }: StudioOperationsDeps) {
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

  function previewOf(operations: readonly Operation[], { lines, phrases, shown, confirm, gains, losses, hidden, stays, warnings, undoable, undo }: FamilyOutcome, by: AskedBy = { via: "screen" }): StudioPreview {
    const seen = { confirm: asksYes({ confirm }, by), lines, ...(phrases ? { phrases } : {}), shown, gains, losses, hidden, ...(stays ? { stays } : {}), ...(warnings ? { warnings } : {}), undoable: undoable && undo.length > 0 };
    // Its lines name the groups; the id of one made in this call is another each time it runs.
    return { mark: createHash("sha256").update(JSON.stringify([operations, { ...seen, warnings: warnings?.map(({ code }) => code) }])).digest("hex"), ...seen };
  }

  const present = (viewer: StudioViewer): StudioViewer => {
    const who = asNow(viewer);
    if (!who) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
    return who;
  };

  /** Security: refuses what the bot's owner may not do now (ADR 0012). It plans the same operations as the owner, up to
   * where they would be written, and leaves nothing behind; what they waited for was waited for by the rehearsal. */
  function boundBy(owner: StudioViewer, family: OperationFamily, operations: readonly Operation[], via: OperationPath): void {
    const who = present(owner), planned = new Error("planned");
    let may = false;
    const stop = () => { may = true; throw planned; };
    try {
      void Promise.resolve(family.run(who, operations, { expect: stop, record: stop }, via, personId(who.person))).catch(() => {});
    } catch { /* told by `may` */ }
    if (!may) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
  }

  const missing = () => new StudioRefusal(404, "missing", "server.studio.refused.missing");
  const undone = () => new StudioRefusal(409, "undone", "server.studio.refused.undone");
  const notUndoable = () => new StudioRefusal(409, "not-undoable", "server.studio.refused.notUndoable");
  /** The change, while it may still be taken back: what it touched is as it left it. */
  function undoableNow(viewer: StudioViewer, id: string) {
    const change = changes.find(id);
    if (!change) throw missing();
    if (change.undoneAt !== null) throw undone();
    const family = change.undo && familyOf(change.undo[0]!.op);
    if (!change.undo || !family || !change.touched.length) throw notUndoable();
    const since = changedSince(change.touched, (key) => family.valueOf(key, viewer));
    if (since !== null) {
      const { line, params } = sinceLine(since, (of) => (!of.startsWith("resource:") ? nodeName(viewer, of) : may(viewer.auth, "connectors.manage") ? of.split(":").slice(2).join(":") : null));
      throw new StudioRefusal(409, "stale", line, undefined, params);
    }
    return { change, undo: change.undo, family };
  }
  /** Whether it is the author's own, just made. Security: who may not give does not give back by undoing, but for that. */
  function fresh(who: StudioViewer, change: Change, family: OperationFamily): boolean {
    const own = change.by === personId(who.person) && now() - change.at <= OWN_UNDO_MS;
    for (const kept of change.operations) {
      const needed = family.operations[kept.op]?.givenBackBy?.(kept);
      if (needed && !own && !may(who.auth, needed)) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
    }
    return own;
  }
  const mine = (viewer: StudioViewer, { by }: Change) => by === personId(viewer.person);
  /** Security: who may not undo somebody else's change is answered as if there were none, so nothing says that it exists. */
  const veiled = (viewer: StudioViewer, change: Change, error: unknown): unknown => {
    // To who may, the reason: that where it would go back to is gone, in the same words when it is only out of their sight.
    if ((error instanceof OrgError || error instanceof LayoutError) && error.gone) return new StudioRefusal(409, "gone", "server.studio.refused.gone");
    const refusal = refusalOf(error);
    return !mine(viewer, change) && refusal instanceof StudioRefusal && (refusal.status === 403 || refusal.status === 404) ? missing() : refusal;
  };
  /** The change with what undoing it would do. Whether they may comes before how it stands, which is told only to who may. */
  async function looked(viewer: StudioViewer, id: string, via: OperationPath) {
    const change = changes.find(id);
    if (!change) throw missing();
    const family = change.undo && familyOf(change.undo[0]!.op);
    if (mine(viewer, change)) undoableNow(viewer, id);
    if (!change.undo || !family) throw missing();
    // Security invariant: a bot takes back only by what it may do itself.
    if (via === "bot" && change.undo.some(({ op }) => !family.operations[op]?.paths.includes(via))) throw new StudioRefusal(403, "wrong-path", "server.org.failed.denied");
    let outcome: FamilyOutcome | undefined, failed: unknown;
    try {
      fresh(viewer, change, family);
      outcome = await family.rehearse(viewer, change.undo, via);
    } catch (error) {
      failed = veiled(viewer, change, error);
      if (failed instanceof StudioRefusal && failed.status === 404) throw failed;
    }
    undoableNow(viewer, id);
    if (!outcome) throw failed;
    return { change, undo: change.undo, family, outcome };
  }
  /** Throws unless this is what was said yes to, or needs no yes. */
  function agreed(operations: readonly Operation[], outcome: FamilyOutcome, mark: string | undefined, by?: AskedBy): void {
    const seen = previewOf(operations, outcome, by);
    if (mark === undefined && seen.confirm) throw new StudioRefusal(409, "confirm", "server.studio.refused.confirm", seen);
    if (mark !== undefined && mark !== seen.mark) throw new StudioRefusal(409, "changed", "server.studio.refused.changed", seen);
  }

  const told = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw refusalOf(error);
    }
  };

  return {
    /** `owner`: refuses too what the bot's owner may not do, for a yes asked now and given later. */
    preview: (viewer: StudioViewer, raw: unknown, via: OperationPath = "screen", { readOutside, owner }: Pick<AskedBy, "readOutside"> & { owner?: StudioViewer } = {}): Promise<StudioPreview> => told(async () => {
      const { family, operations } = read(raw, via);
      const outcome = await family.rehearse(viewer, operations, via);
      if (owner) boundBy(owner, family, operations, via);
      return previewOf(operations, outcome, { via, readOutside });
    }),

    /** `mark` is the preview's: the yes to what it showed, and to nothing else. `owner`: the bot's, when it is not who asks. */
    apply: (viewer: StudioViewer, raw: unknown, mark?: string, { via = "screen", botId, readOutside, owner }: Partial<AskedBy> & { botId?: string; owner?: StudioViewer } = {}): Promise<StudioApplied> => told(async () => {
      const { family, operations } = read(raw, via);
      const expect = (outcome: FamilyOutcome): void => agreed(operations, outcome, mark, { via, readOutside });
      expect(await family.rehearse(viewer, operations, via));
      if (owner) boundBy(owner, family, operations, via);
      const who = present(viewer), by = personId(who.person);
      let applied: StudioApplied = { change: null, undoable: false };
      const end = await family.run(who, operations, {
        expect,
        record({ kept, undo, undoable, notices = [] }) {
          if (!kept.length) return;
          const back = undoable && undo.length > 0;
          applied = { change: changes.recordChange({ by, via, ...(botId ? { botId } : {}), operations: kept, undo: back ? undo : null, orgVersion: version(),
            touched: touchedBy(kept, (op) => family.operations[op]?.touches, (key) => family.valueOf(key, who)) }), undoable: back, ...(notices.length ? { notice: notices.join("\n") } : {}) };
        },
      }, via, by);
      return end ? { ...applied, notice: end.notice } : applied;
    }),

    /** What undoing it would do, now and for this person. `owner`: the bot's, when it is not who asks. */
    previewUndo: (viewer: StudioViewer, id: string, { via = "screen", readOutside, owner }: Partial<AskedBy> & { owner?: StudioViewer } = {}): Promise<StudioPreview> => told(async () => {
      const { undo, outcome, family } = await looked(viewer, id, via);
      if (owner) boundBy(owner, family, undo, via);
      return previewOf(undo, outcome, { via, readOutside });
    }),

    /** While what it touched is as the change left it, for whoever may do what undoes it. `mark` is the yes to what
     * `previewUndo` showed; without one, only what asks no yes, and the author's own right after it. `notice` is what it could
     * not put back, to be shown in place of a plain "undone". */
    undo: (viewer: StudioViewer, id: string, mark?: string, { via = "screen", readOutside, owner }: Partial<AskedBy> & { owner?: StudioViewer } = {}): Promise<{ notice?: string }> => told(async () => {
      // What it waits for is waited for here; what it finds is asked again below, where it is written. The run takes the very
      // operations that were looked at: a family finds by them what it waited for.
      const { change, undo, family } = await looked(viewer, id, via);
      if (owner) boundBy(owner, family, undo, via);
      const who = present(viewer), by = personId(who.person);
      let notice = "", back: boolean;
      try {
        back = fresh(who, change, family);
      } catch (error) {
        throw veiled(who, change, error);
      }
      undoableNow(who, id);
      await Promise.resolve(family.run(who, undo, {
        back,
        // By a bot, the yes is asked even of the author's own just made.
        expect(outcome) { if (via === "bot" || !back || mark !== undefined) agreed(undo, outcome, mark, { via, readOutside }); },
        record({ notices = [] }) {
          if (!changes.undone(id, by)) throw undone();
          notice = notices.join("\n");
        },
      }, via, by)).catch((error: unknown) => { throw veiled(who, change, error); });
      return notice ? { notice } : {};
    }),
  };
}
export type StudioOperations = ReturnType<typeof createStudioOperations>;
