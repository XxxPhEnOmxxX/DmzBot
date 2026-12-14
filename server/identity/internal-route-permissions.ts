// What a bot's turn needs to call each internal route in server mode (ADR 0012; decided route by route in Q188 to Q203 of
// 2026-12-13-05). A turn holds what whoever asked for it and the bot's owner both hold (turn-authority.ts). Code that adds
// an internal route adds its line here, or scripts/testing/internal-route-ratchet.test.ts fails and lists it; the server
// refuses a route without a line. Local mode never reads this table.
//
// Reading a line:
// - `turn`: one permission, any one of several, or "chat" for what chatting with the bot already allows. "off" is a route
//   that server mode does not have: 404, as `off` in route-permissions.ts.
// - `also`: a route whose exact permission depends on its body. Until the body is read for it (task 3b), every one of these
//   is asked for too, so no body gets more than it may.
// The bot's own settings are not here: each route's fences read them, before and after this.
import type { Permission } from "../../shared/identity/permissions.ts";
import { createRouteTable, type Method } from "./route-match.ts";

export type TurnRule = Permission | readonly Permission[] | "chat" | "off";
export interface InternalRoute {
  methods: readonly Method[];
  path: string;
  turn: TurnRule;
  also?: readonly Permission[];
  why?: string;
}

const ROOT = "/api/internal/";
const line = (turn: TurnRule, methods: readonly Method[], path: string, extra: { also?: readonly Permission[]; why?: string } = {}): InternalRoute => ({ methods, path: ROOT + path, turn, ...extra });
const get = (turn: TurnRule, ...paths: readonly string[]) => paths.map((path) => line(turn, ["GET"], path));
const post = (turn: TurnRule, ...paths: readonly string[]) => paths.map((path) => line(turn, ["POST"], path));
const off = (why: string, methods: readonly Method[], ...paths: readonly string[]) => paths.map((path) => line("off", methods, path, { why }));

export const INTERNAL_ROUTES: readonly InternalRoute[] = [
  // ── The turn's own work, in its conversation ─────────────────────────────────────────────────────────────────────────
  ...post("chat", "hook", "tool-result", "tool-timing", "options-card", "attach-file", "voice-note", "speech/generate", "images/generate",
    "images/edit", "videos/generate", "helpers/decide", "helpers/extract", "what-changed", "board/add", "board/list", "board/update",
    "waits", "waits/cancel", "check-backs", "notifications/read", "thread-title"),
  ...get("chat", "tool-result", "engine-limits", "notifications", "waits", "models", "skills", "mcp-servers", "triggers", "trigger-events"),
  ...post("chat", "x/search", "x/user-posts", "x/post", "x/profile", "research/search", "research/endpoint", "research/call"),
  // Its own conversations, folders, bots and rooms: what they may see is each route's own filter.
  ...get("chat", "agents", "rooms", "room-targets", "threads", "folders", "session-search", "session-read", "assignment-status", "team-setup-catalog", "team-library"),
  ...post("chat", "threads", "threads/:id/close", "main-thread", "folders", "folders/move"),
  // Work and messages between bots, rooms and people (Q193).
  ...post("chat", "coordinate-bots", "retry-thread", "post-to-thread", "post-to-room", "people/message", "bursts"),
  // Apps already connected, and asking a person for one, for a secret or for a sign-in (Q197, Q198).
  ...post("chat", "connectors/mcp", "connectors/request", "connectors/find", "email/mcp", "data/mcp", "request-credential", "request-sign-in"),
  // The bot's browser runs in the bot box, under the fixed network blocks (Q199).
  ...post("chat", "browser/mcp"),
  // Each step of a saved flow calls its own route with the same bearer, which asks for its own permission (Q200).
  ...post("chat", "skill-burgers/run", "skill-burgers/resume"),
  // Transport alone: the server behind it calls the routes here with the same bearer, and each asks for its own (Q203).
  ...post("chat", "mcp-http/:kind"),

  // ── Making and publishing ────────────────────────────────────────────────────────────────────────────────────────────
  ...post("publish.create", "pages/publish", "pages/unpublish", "apps/publish"),
  ...post("bots.create", "create-bot"),
  ...post("rooms.create", "create-room", "manage-room"),

  // ── What every later turn of the bot gets, whoever asks (Q195, Q196, Q200) ──────────────────────────────────────────
  ...post("bots.manage", "memory", "memory/log", "team-memory", "skills/stage", "skill-burgers/edit", "skill-burgers/undo", "model-requests", "bot-deletion-requests"),

  // ── A computer, and a saved sign-in typed into a page (Q198) ────────────────────────────────────────────────────────
  ...post("bots.trust", "vm-exec", "computer/mcp", "computer/select", "computer/journal", "computer-asks", "cloud-computer/reset", "fill-login"),
  ...get("bots.trust", "computer/select", "computer-control"),

  // ── Where the body decides ───────────────────────────────────────────────────────────────────────────────────────────
  line(["routines.create", "webhooks.create"], ["POST"], "trigger-requests", { also: ["routines.create", "webhooks.create"], why: "a schedule, a webhook or an app's trigger, by `kind`" }),
  line("server.manage", ["POST"], "app-settings", { also: ["providers.manage", "connectors.manage", "usage.manage", "bots.manage"], why: "by the area of the setting" }),
  line("connectors.manage", ["POST"], "mcp-servers", { also: ["bots.trust"], why: "a server that runs a command takes bots.trust too" }),
  line("bots.create", ["POST"], "team-setup-requests", { also: ["bots.manage", "bots.trust"], why: "it makes bots, changes bots and makes departments" }),
  line("publish.create", ["POST"], "share", { also: ["bots.create", "bots.manage"], why: "publishing, importing or exporting a bot" }),
  line("bots.manage", ["POST"], "profile-requests", { also: ["bots.trust"], why: "the bot's folder takes bots.trust" }),

  // ── Not in server mode (Q201, Q202) ──────────────────────────────────────────────────────────────────────────────────
  ...off("server mode has no meetings", ["POST"], "meetings/join", "meetings/status", "meetings/chat", "meetings/leave", "meetings/notes"),
  ...off("a lent computer, going away with Cloud", ["GET", "POST"], "shared-computers"),
  ...off("an MCP server on a lent computer, going away with Cloud", ["GET", "POST", "PUT", "PATCH", "DELETE"], "lent/mcp/:name"),
  ...off("a paired phone, going away with Cloud", ["POST"], "device/mcp", "phone/claim"),
];

const TABLE = createRouteTable(INTERNAL_ROUTES);

/** The line that rules a turn's call, or null when there is none, and then the call is refused. */
export const internalRuleOf = (method: string, path: string): InternalRoute | null => TABLE.find(method, path);

/** Whether the line covers a path (the method aside), for the ratchet. */
export const internalLineCovers = (entry: InternalRoute, path: string): boolean => TABLE.covers(entry, path);
