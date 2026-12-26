import { editorOf } from "../host/automation-authority.ts";
import type { IncomingMessage } from "node:http";
import { runReceipt } from "../automation-summary.ts";
import { routineForViewer, routineRunVisible, routineVisible, routineWhole, type VisibleSet } from "../bot-visibility.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { routineModelRefusal, type RoutineModelChecks } from "../routine-input.ts";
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
  routineModelChecks: RoutineModelChecks;
  withRoutineWriter<T>(writer: string, work: () => T): T;
  actorKey(auth: Extract<RequestAuth, { kind: "session" }>): string;
  cloudNobodyKey: string;
  cloudOwnerSession(auth: RequestAuth): boolean;
  phonesRoutineAuthors: RoutineAuthors | null;
  phonesRoutineEdited(auth: RequestAuth, routine: Routine, ownerPrompt: boolean): void;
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
        ...routineHistoryFor(routines, url.searchParams, (routine) => routineWhole(routine, visible)),
        runLimits: routineRunLimits(),
      });
    }
    const routineBodyRefusal = (body: unknown, existing?: Routine): { status: number; error: string } | null => {
      const hidden = deps.hiddenRoutineTarget(body, visible);
      const notYours = deps.teamRoutines.bodyRefusal(auth, body);
      return hidden ? { status: 404, error: hidden } : notYours ?? routineModelRefusal(body, deps.routineModelChecks, existing);
    };
    if (path === "/api/routines" && method === "POST") {
      const body = await readBody(req as IncomingMessage);
      const refused = routineBodyRefusal(body);
      if (refused) return json(res, refused.status, { error: refused.error });
      const writer = auth.kind === "session" ? deps.actorKey(auth) : deps.cloudNobodyKey;
      const routine = deps.withRoutineWriter(writer, () => routines.create(deps.teamRoutines.justMe(auth, body) as never, undefined, editorOf(auth)));
      if (may(auth, "server.manage")) deps.phonesRoutineAuthors?.record(routine.id, routine);
      return json(res, 201, { routine });
    }
    if (path === "/api/routines/wake" && method === "GET") {
      return json(res, 200, routines.wakeHold());
    }
    // Someone else's routine does not exist for who may not see it, whatever id they kept.
    const named = path.match(/^\/api\/routines\/([\w-]+)(?:\/run)?$/)?.[1];
    const theirs = named ? routines.listRoutines().find((candidate) => candidate.id === named) : undefined;
    if (theirs && visible.anothersRoutine(theirs) && !visible.routineShown(theirs)) return json(res, 404, { error: "no such routine" });
    let routineMatch = path.match(/^\/api\/routines\/([\w-]+)\/run$/);
    if (routineMatch && method === "POST") {
      const run = routines.runNow(routineMatch[1]!, undefined, editorOf(auth));
      if (run && may(auth, "server.manage")) deps.recordOwnerStartedRun(run.id);
      // Whoever only sees its summary started it in its author's name: which run, not what it says.
      return run ? json(res, 201, { run: routineRunVisible(run, visible) ? run : runReceipt(run) }) : json(res, 404, { error: "no such routine" });
    }
    routineMatch = path.match(/^\/api\/routines\/([\w-]+)$/);
    if (routineMatch && method === "PATCH") {
      const id = routineMatch[1]!;
      const body = await readBody(req as IncomingMessage);
      const held = routines.listRoutines().find((candidate) => candidate.id === id);
      const refused = routineBodyRefusal(body, held);
      if (refused) return json(res, refused.status, { error: refused.error });
      const editor = editorOf(auth), by = editor && held && !routineWhole(held, visible) ? { ...editor, summaryOnly: true as const } : editor;
      const authors = deps.phonesRoutineAuthors;
      const before = authors ? routines.listRoutines().find((candidate) => candidate.id === id) : undefined;
      const wasOwners = Boolean(before && authors?.authored(before.id, before));
      const writer = auth.kind === "session" && !deps.cloudOwnerSession(auth) ? deps.actorKey(auth) : deps.cloudNobodyKey;
      const routine = deps.withRoutineWriter(writer, () => routines.update(id, deps.teamRoutines.justMe(auth, body, id) as never, undefined, by));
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
      const held = routines.listRuns().find((candidate) => candidate.id === runMatch[1]);
      if (held && !routineRunVisible(held, visible)) return json(res, 404, { error: "no such active run" });
      const run = runMatch[2] === "cancel"
        ? await routines.cancelRun(runMatch[1]!)
        : routines.markSeen(runMatch[1]!);
      return run ? json(res, 200, { run }) : json(res, 404, { error: "no such active run" });
    }
    return PASS;
  };
}
