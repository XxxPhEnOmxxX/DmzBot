// The structure of the organisation, whole, as one person may see it, and its operations (2026-12-27-85):
//   GET  /api/studio?open=<id>,<id>    → StudioView; its `version` is the ETag, and If-None-Match with it answers 304.
//                                      The items of a bot not in `open` come as names; without `open`, all come whole
//   GET  /api/studio/link-targets?from=<node> → { targets: StudioLinkTarget[] }: where a line pulled from it may land
//   GET  /api/studio/changes?node=&before= → StudioHistory: what was changed, newest first, as this person may read it
//   POST /api/studio/preview           { operations } → StudioPreview; writes nothing
//   POST /api/studio/apply             { operations, mark? } → StudioApplied; 409 with the preview when a yes is missing
//                                      or what it was given to changed
//   POST /api/studio/changes/:id/preview → StudioPreview of undoing it; writes nothing
//   POST /api/studio/changes/:id/undo  { mark? } → { notice? }: what it could not put back, shown in place of a plain
//                                      "undone"; 409 as `apply`, or naming what changed since
//   GET  /api/studio/asks              → { asks: StudioAsk[] }: what waits for this person's yes, answered by its card
//   GET  /api/studio/marks/:id         → StudioMark: what a bot just changed for this person, with only the nodes they see
//                                        and, of a change of the history, its lines as they read them
// For a signed-in person in their own browser: a script token is refused. A refusal says its `code`, and `error` in the
// person's language.
import { z } from "zod";

import type { StudioAsks } from "../studio/asks.ts";
import type { StudioMarks } from "../studio/marks.ts";
import { studioView, studioViewNow, type StudioDeps } from "../studio/view.ts";
import { StudioRefusal, type StudioOperations } from "../studio/apply.ts";
import type { StudioViewer } from "../studio/structure.ts";
import type { createStudioHistory } from "../studio/history-reader.ts";
import type { createLinkTargets } from "../studio/link-targets.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

export interface StudioRouteDeps {
  studio: StudioDeps;
  operations: StudioOperations;
  marks: Pick<StudioMarks, "get">;
  asks: Pick<StudioAsks, "of">;
  linkTargets: ReturnType<typeof createLinkTargets>;
  history: ReturnType<typeof createStudioHistory>;
  viewer(auth: Extract<RequestAuth, { kind: "session" }>): StudioViewer;
  language?(person: string): string | undefined;
}

const CHANGE = /^\/api\/studio\/changes\/([\w-]{1,64})\/(preview|undo)$/;
const MARK = /^\/api\/studio\/marks\/([\w-]{1,64})$/;
const undoBody = z.object({ mark: z.string().max(128).optional() }).strict();
// The operations are read by their families (server/studio/apply.ts).
const applyBody = z.object({ operations: z.unknown(), mark: z.string().max(128).optional() }).strict();

export function createStudioRoutes({ studio, operations, marks, asks: waiting, linkTargets, history, viewer, language }: StudioRouteDeps): RouteHandler {
  const read = async ({ req, res, url, json }: RouteContext, who: StudioViewer) => {
    const open = url.searchParams.get("open");
    const view = await studioView(who, studio, open === null ? undefined : new Set(open.split(",")));
    const etag = `"${view.version}"`;
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, no-cache");
    const held = String(req.headers["if-none-match"] ?? "").split(",").map((one) => one.trim().replace(/^W\//, ""));
    if (!held.includes(etag)) return json(res, 200, view);
    res.writeHead(304);
    res.end();
  };

  return async (ctx) => {
    const { req, res, path, method, auth, json, readBody } = ctx;
    const reads = method === "GET" && path === "/api/studio", pulls = method === "GET" && path === "/api/studio/link-targets";
    const past = method === "GET" && path === "/api/studio/changes";
    const asks = method === "POST" && (path === "/api/studio/preview" || path === "/api/studio/apply");
    const [, change, doing] = (method === "POST" && CHANGE.exec(path)) || [];
    const marked = method === "GET" ? MARK.exec(path)?.[1] : undefined, awaited = method === "GET" && path === "/api/studio/asks";
    if (!reads && !pulls && !past && !asks && !change && !marked && !awaited) return PASS;
    if (auth.kind !== "session" || auth.session.token || !auth.session.userId) return json(res, 403, userError("serverError.identity.forbidden"));
    const who = viewer(auth);
    if (reads) return read(ctx, who);
    if (awaited) return json(res, 200, { asks: await waiting.of(who.person, auth) });
    if (marked) {
      const found = marks.get(who.person, marked);
      if (!found) return json(res, 404, { error: serverLine(language?.(who.person), "server.studio.refused.missing"), code: "missing" });
      const view = studioViewNow(who, studio), seen = new Set([view.root, ...view.nodes.map(({ id }) => id)]);
      const { change: made, ...mark } = found;
      // In words only what their history says of it now: the mark keeps no name.
      const lines = made === undefined ? undefined : (await history(who, { ids: [made] })).rows[0]?.lines;
      return json(res, 200, { ...mark, nodes: mark.nodes.filter((id) => seen.has(id)), ...(lines ? { lines } : {}) });
    }
    if (past) {
      const asked = ctx.url.searchParams;
      return json(res, 200, await history(who, { node: asked.get("node") ?? undefined, before: asked.get("before") ?? undefined }));
    }
    if (pulls) {
      const targets = await linkTargets(who, ctx.url.searchParams.get("from") ?? "");
      return targets ? json(res, 200, { targets }) : json(res, 404, { error: serverLine(language?.(who.person), "server.studio.refused.missing"), code: "missing" });
    }
    try {
      if (change && doing === "preview") return json(res, 200, await operations.previewUndo(who, change));
      if (change) {
        // One that can't be read is no yes: what needs it is refused with what there is to see.
        return json(res, 200, await operations.undo(who, change, undoBody.safeParse(await readBody(req)).data?.mark));
      }
      const body = applyBody.safeParse(await readBody(req)).data;
      if (path === "/api/studio/preview") return json(res, 200, await operations.preview(who, body?.operations));
      return json(res, 200, await operations.apply(who, body?.operations, body?.mark));
    } catch (error) {
      if (!(error instanceof StudioRefusal)) throw error;
      const words = serverLine(language?.(who.person), error.line, error.params);
      return json(res, error.status, { error: words, code: error.code, ...(error.preview ? { preview: error.preview } : {}) });
    }
  };
}
