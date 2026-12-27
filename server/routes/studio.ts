// The structure of the organisation, whole, as one person may see it (2026-12-27-85):
//   GET /api/studio   → StudioView; its `version` is the ETag, and If-None-Match with it answers 304
// For a signed-in person in their own browser: a script token is refused.
import { studioView, type StudioDeps } from "../studio/view.ts";
import type { StudioViewer } from "../studio/structure.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export interface StudioRouteDeps {
  studio: StudioDeps;
  viewer(auth: Extract<RequestAuth, { kind: "session" }>): StudioViewer;
}

export function createStudioRoutes({ studio, viewer }: StudioRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json }) => {
    if (path !== "/api/studio" || method !== "GET") return PASS;
    if (auth.kind !== "session" || auth.session.token || !auth.session.userId) return json(res, 403, userError("serverError.identity.forbidden"));
    const view = await studioView(viewer(auth), studio);
    const etag = `"${view.version}"`;
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, no-cache");
    const held = String(req.headers["if-none-match"] ?? "").split(",").map((one) => one.trim().replace(/^W\//, ""));
    if (!held.includes(etag)) return json(res, 200, view);
    res.writeHead(304);
    res.end();
  };
}
