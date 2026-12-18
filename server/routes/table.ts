// server/index.ts runs this right after the auth gate, so every handler here is already authenticated.
import { announcementRoutes } from "./announcements.ts";
import { ownMcpHttpRoutes } from "./own-mcp-http.ts";
import { dispatchRoutes, PASS, type RouteContext, type RouteHandler } from "./pass.ts";
import { webPanelRoutes } from "./web-panels.ts";

export { dispatchRoutes, PASS, type RouteContext, type RouteHandler };

/** Modules with no wiring from index.ts are listed here; index.ts pushes the rest. */
export const ROUTES: RouteHandler[] = [ownMcpHttpRoutes, webPanelRoutes, announcementRoutes];
