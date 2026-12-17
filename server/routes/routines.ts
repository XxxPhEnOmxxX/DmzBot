import { editorOf } from "../host/automation-authority.ts";
import type { IncomingMessage } from "node:http";
import { routineForViewer, routineRunVisible, routineVisible, type VisibleSet } from "../bot-visibility.ts";
import { standInAmong } from "../host/stand-in-guard.ts";
import type { RequestAuth } from "../request-auth.ts";
import { routineModelRefusal, type RoutineModelChecks } from "../routine-input.ts";
import { routineLendRefusal } from "../routine-lending.ts";
import { routineRunLimits } from "../routine-run-limits.ts";
import { routineHistoryFor, routineRunsFor } from "../routine-run-window.ts";
import type { Routine, RoutineManager } from "../routines.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

interface RoutineAuthors {
  record(id: string, routine: Routine): void;
  authored(id: string, routine: Routine): boolean;
  remove(id: string): void;
}

export interface RoutineRouteDeps {
  routines(): RoutineManager;
  visibleFor(auth: RequestAuth): VisibleSet;
  hiddenRoutineTarget(body: unknown, visible: VisibleSet): string | null;
  teamRoutines: {
    bodyRefusal(auth: RequestAuth, body: unknown): { status: number; error: string } | null;
    justMe(auth: RequestAuth, body: unknown, existingId?: string): unknown;
  };
  standIns(): ReadonlyMap<string, { name: string }>;
  ownHomeOwner(auth: RequestAuth): boolean;
  routineLending(): { enabled: boolean; computers: readonly { id: string; owner?: string }[] } | boolean;
  routineModelChecks: RoutineModelChecks;
  withRoutineWriter<T>(writer: string, work: () => T): T;
  actorKey(auth: Extract<RequestAuth, { kind: "session" }>): string;
  cloudNobodyKey: string;
  cloudOwnerSession(auth: RequestAuth): boolean;
  ownerOrAdmin(auth: RequestAuth): boolean;
  phonesRoutineAuthors: RoutineAuthors | null;
  phonesRoutineEdited(auth: RequestAuth, routine: Routine, ownerPrompt: boolean): void;
  moveFrozen(): boolean;
  recordOwnerStartedRun(runId: string): void;
}

export function createRoutineRoutes(deps: RoutineRouteDeps): RouteHandler {
  return async ({ req, res, url, path, method, auth, json, readBody }: RouteContext) => {
    const visible = deps.visibleFor(auth);
    const routines = deps.routines();
    if (path === "/api/routines" && method === "GET") {
      return json(res, 200, {
        routines: routines.listRoutines().filter((routine) => routineVisible(routine, visible)).map((routine) => routineForViewer(routine, visible)),
        runs: routineRunsFor((from, to) => routines.listRuns(from, to), url.searchParams).filter((run) => routineRunVisible(run, visible)),
        ...routineHistoryFor(routines, url.searchParams, (routine) => routineVisible(routine, visible)),
        runLimits: routineRunLimits(),
      });
    }
    const routineBodyRefusal = (body: unknown, existing?: Routine): { status: number; error: string } | null => {
      const hidden = deps.hiddenRoutineTarget(body, visible);
      const notYours = deps.teamRoutines.bodyRefusal(auth, body);
      const elsewhere = standInAmong(deps.standIns(), [(body as { botId?: unknown } | null)?.botId]);
      if (elsewhere) return { status: 409, error: elsewhere.error };
      return hidden ? { status: 404, error: hidden } : notYours ?? routineLendRefusal(body, existing, deps.ownHomeOwner(auth), deps.routineLending() as never) ?? routineModelRefusal(body, deps.routineModelChecks, existing);
    };
    if (path === "/api/routines" && method === "POST") {
      const body = await readBody(req as IncomingMessage);
      const refused = routineBodyRefusal(body);
      if (refused) return json(res, refused.status, { error: refused.error });
      const writer = auth.kind === "session" ? deps.actorKey(auth) : deps.cloudNobodyKey;
      const routine = deps.withRoutineWriter(writer, () => routines.create(deps.teamRoutines.justMe(auth, body) as never, undefined, editorOf(auth)));
      if (deps.ownerOrAdmin(auth)) deps.phonesRoutineAuthors?.record(routine.id, routine);
      return json(res, 201, { routine });
    }
    if (path === "/api/routines/wake" && method === "GET") {
      return json(res, 200, deps.moveFrozen() ? { hold: false } : routines.wakeHold());
    }
    // Someone else's routine does not exist for who may not see it, whatever id they kept.
    const named = path.match(/^\/api\/routines\/([\w-]+)(?:\/run)?$/)?.[1];
    const theirs = named ? routines.listRoutines().find((candidate) => candidate.id === named) : undefined;
    if (theirs && visible.anothersRoutine(theirs) && !visible.routineShown(theirs)) return json(res, 404, { error: "no such routine" });
    let routineMatch = path.match(/^\/api\/routines\/([\w-]+)\/run$/);
    if (routineMatch && method === "POST") {
      const run = routines.runNow(routineMatch[1]!, undefined, editorOf(auth));
      if (run && deps.ownerOrAdmin(auth)) deps.recordOwnerStartedRun(run.id);
      return run ? json(res, 201, { run }) : json(res, 404, { error: "no such routine" });
    }
    routineMatch = path.match(/^\/api\/routines\/([\w-]+)$/);
    if (routineMatch && method === "PATCH") {
      const id = routineMatch[1]!;
      const body = await readBody(req as IncomingMessage);
      const refused = routineBodyRefusal(body, routines.listRoutines().find((candidate) => candidate.id === id));
      if (refused) return json(res, refused.status, { error: refused.error });
      const authors = deps.phonesRoutineAuthors;
      const before = authors ? routines.listRoutines().find((candidate) => candidate.id === id) : undefined;
      const wasOwners = Boolean(before && authors?.authored(before.id, before));
      const writer = auth.kind === "session" && !deps.cloudOwnerSession(auth) ? deps.actorKey(auth) : deps.cloudNobodyKey;
      const routine = deps.withRoutineWriter(writer, () => routines.update(id, deps.teamRoutines.justMe(auth, body, id) as never, undefined, editorOf(auth)));
      if (routine) deps.phonesRoutineEdited(auth, routine, wasOwners || Boolean(body && typeof body === "object" && "prompt" in body));
      return routine ? json(res, 200, { routine: routineForViewer(routine, visible) }) : json(res, 404, { error: "no such routine" });
    }
    if (routineMatch && method === "DELETE") {
      const id = routineMatch[1]!;
      const removed = routines.remove(id);
      if (removed) deps.phonesRoutineAuthors?.remove(id);
      return removed ? json(res, 200, { ok: true }) : json(res, 404, { error: "no such routine" });
    }
    if (path === "/api/routine-runs/seen-all" && method === "POST") {
      return json(res, 200, { runs: routines.markAllSeen((run) => routineVisible(run, visible)) });
    }
    const runMatch = path.match(/^\/api\/routine-runs\/([\w-]+)\/(cancel|seen)$/);
    if (runMatch && method === "POST") {
      const run = runMatch[2] === "cancel"
        ? await routines.cancelRun(runMatch[1]!)
        : routines.markSeen(runMatch[1]!);
      return run ? json(res, 200, { run }) : json(res, 404, { error: "no such active run" });
    }
    return PASS;
  };
}
