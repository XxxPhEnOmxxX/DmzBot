// What a bot's turn needs to call each internal route in server mode (ADR 0012; decided route by route in Q188 to Q203 of
// 2026-12-13-05). A turn holds what whoever asked for it and the bot's owner both hold (turn-authority.ts). Code that adds
// an internal route adds its line here, or scripts/testing/internal-route-ratchet.test.ts fails and lists it; the server
// refuses a route without a line.
//
// Reading a line:
// - `turn`: one permission, any one of several, or "chat" for what chatting with the bot already allows. "off" is a route
//   that server mode does not have: 404, as `off` in route-permissions.ts.
// - `body`: `turn` is the least that gets there; the body, or the conversation it comes from, asks for the rest in
//   server/host/internal-body-needs.ts.
// The bot's own settings are not here: each route's fences read them, before and after this.
import type { Permission } from "../../shared/identity/permissions.ts";
import { createRouteTable, type Method } from "./route-match.ts";

export type TurnRule = Permission | readonly Permission[] | "chat" | "off";
export interface InternalRoute {
  methods: readonly Method[];
  path: string;
  turn: TurnRule;
  body?: true;
  why?: string;
}

const ROOT = "/api/internal/";
const line = (turn: TurnRule, methods: readonly Method[], path: string, extra: { body?: true; why?: string } = {}): InternalRoute => ({ methods, path: ROOT + path, turn, ...extra });
const get = (turn: TurnRule, ...paths: readonly string[]) => paths.map((path) => line(turn, ["GET"], path));
const post = (turn: TurnRule, ...paths: readonly string[]) => paths.map((path) => line(turn, ["POST"], path));
const byBody = (turn: TurnRule, why: string, ...paths: readonly string[]) => paths.map((path) => line(turn, ["POST"], path, { body: true, why }));

export const INTERNAL_ROUTES: readonly InternalRoute[] = [
  // ── The turn's own work, in its conversation ─────────────────────────────────────────────────────────────────────────
  ...post("chat", "hook", "tool-result", "tool-timing", "options-card", "attach-file", "voice-note", "speech/generate", "images/generate",
    "images/edit", "videos/generate", "helpers/decide", "helpers/extract", "what-changed",
    "waits", "waits/cancel", "check-backs", "notifications/read", "thread-title"),
  ...get("chat", "tool-result", "engine-limits", "notifications", "waits", "models", "skills", "skill-read", "mcp-servers", "triggers", "trigger-events"),
  ...post("chat", "x/search", "x/user-posts", "x/post", "x/profile", "research/search", "research/endpoint", "research/call"),
  // Its own conversations, folders, bots and rooms: what they may see is each route's own filter.
  ...get("chat", "agents", "rooms", "room-targets", "threads", "folders", "session-search", "session-read", "assignment-status", "team-setup-catalog", "team-library"),
  ...post("chat", "threads", "threads/:id/close", "main-thread", "folders", "folders/move"),
  // The structure, as the person sees it, and their changes to it: who may do each is the operation's own to ask (studio/requests.ts).
  ...get("chat", "studio"), ...post("chat", "studio"),
  // Work and messages between bots, rooms and people (Q193).
  ...post("chat", "coordinate-bots", "retry-thread", "post-to-thread", "post-to-room", "people/message", "bursts", "agent-links"),
  // The tool asks for publish.create or server.manage itself, by what is asked (host/page-link-tool.ts).
  ...post("chat", "page-links"),
  // An event returned to the entry channel that woke it, about its own subject: only that channel's own turn gets past it.
  ...post("chat", "channel-event"),
  // The messenger conversation the turn answers, passed on or told to stop: which, and to whom, the server says (host/messenger-transfer.ts).
  ...post("chat", "messenger"),
  // The bot's other lines of work: which of them, and what may be done there, is who asks' (work-lines/access.ts).
  ...get("chat", "lines"), ...post("chat", "line-act", "demands"),
  // Apps already connected, and asking a person for one, for a secret or for a sign-in (Q197, Q198).
  ...post("chat", "connectors/mcp", "connectors/request", "connectors/find", "email/mcp", "data/mcp", "request-credential", "request-sign-in"),
  // The bot's browser runs in the bot box, under the fixed network blocks (Q199).
  ...post("chat", "browser/mcp"),
  // Each step of a saved flow calls its own route with the same bearer, which asks for its own permission (Q200).
  ...post("chat", "skill-burgers/run", "skill-burgers/resume"),
  // Transport alone: the server behind it calls the routes here with the same bearer, and each asks for its own (Q203).
  ...post("chat", "mcp-http/:kind"),
  // Whether a person's own MCP server may be called now; the call itself runs in the turn's own process.
  ...post("chat", "mcp-call"),

  // ── Making and publishing ────────────────────────────────────────────────────────────────────────────────────────────
  ...post("publish.create", "pages/publish", "pages/unpublish", "apps/publish"),
  ...post("bots.create", "create-bot"),
  ...post("rooms.create", "create-room", "manage-room"),

  // ── What every later turn of the bot gets, whoever asks (Q195, Q196, Q200) ──────────────────────────────────────────
  ...post("bots.manage", "team-memory"),
  ...byBody("chat", "for whoever manages the bot it names", "bot-deletion-requests"),

  // ── A computer, and a saved sign-in typed into a page (Q198) ────────────────────────────────────────────────────────
  ...post("bots.trust", "vm-exec", "computer/mcp", "computer/select", "computer/journal", "cloud-computer/reset", "fill-login"),
  ...get("bots.trust", "computer/select", "computer-control"),

  // ── Where the body decides ───────────────────────────────────────────────────────────────────────────────────────────
  ...byBody(["routines.create", "webhooks.create"], "a schedule, or a webhook or an app's trigger", "trigger-requests"),
  ...byBody("chat", "by the area of the setting", "app-settings"),
  ...byBody("chat", "listing is chat; a change is connectors.manage, and bots.trust for a server that runs a program", "mcp-servers"),
  ...byBody("chat", "reading, trying and the guide are chat; a change is webhooks.create", "event-channel"),
  ...byBody("chat", "publishing, importing or exporting a bot", "share"),
  ...byBody("chat", "the owner's own bot, when they ask; any other skill change is bots.manage", "skills/stage"),
  ...byBody("chat", "whoever saved the Skill Burger, when they ask their own bot; else bots.manage", "skill-burgers/edit", "skill-burgers/undo"),
  ...byBody("chat", "it makes bots, changes bots and makes departments", "team-setup-requests"),
  ...byBody("chat", "for the bot's owner or bots.manage; its folder takes bots.trust too", "profile-requests", "model-requests"),
  ...byBody("chat", "the asker's own notes are theirs; the bot's common ones and a room's reach everyone", "memory", "memory/log"),

  // ── Not in server mode (Q201, Q202) ──────────────────────────────────────────────────────────────────────────────────
];

const TABLE = createRouteTable(INTERNAL_ROUTES);

/** The line that rules a turn's call, or null when there is none, and then the call is refused. */
export const internalRuleOf = (method: string, path: string): InternalRoute | null => TABLE.find(method, path);

/** Whether the line covers a path (the method aside), for the ratchet. */
export const internalLineCovers = (entry: InternalRoute, path: string): boolean => TABLE.covers(entry, path);
