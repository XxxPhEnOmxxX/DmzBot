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
// What the bot itself may be without is said apart, in ROUTE_USES: the tools a route serves, or the server it stands for.
// Its other settings are not here: each route's fences read them, before and after this.
import type { Permission } from "../../shared/identity/permissions.ts";
import { OWN_APPS_SERVER } from "../../shared/own-apps.ts";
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
  // Writing first to someone outside: by whose order, and by which channel, the server says (host/messenger-order.ts).
  ...post("chat", "write-first"),
  // The connections marked for a messenger's group: each call is judged there by who asked (host/messenger-group-turns.ts).
  ...post("chat", "group-connections"),
  // The bot's other lines of work: which of them, and what may be done there, is who asks' (work-lines/access.ts).
  ...get("chat", "lines"), ...post("chat", "line-act", "demands"),
  // Apps already connected, and asking a person for one, for a secret or for a sign-in (Q197, Q198).
  ...post("chat", "connectors/mcp", "connectors/request", "connectors/find", "email/mcp", "data/mcp", "connection-requests", "request-credential", "request-sign-in"),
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

/** What a route is part of, so that what was turned off or left out for a bot holds here as in its list of tools: any
 * program in the bot's box can call a route with the turn's own bearer. `tools` are names on the agents server, a member's
 * where the route is one action's (shared/agents-tool-names.ts); which capability each is in is said in
 * shared/capabilities.ts alone. The call is refused when the bot has none of them. `named`: the body says which one; null,
 * none. `server`: the route is that whole MCP server. `asks`: it is that one
 * tool of any of these servers. `flow`: a step of a saved flow looks
 * it up too, to do what the person who saved it asked, and then the bot's limits are not asked: the bearer for that is the
 * server's own and never reaches the bot. `none`: no limit of the bot's is about it, and why. */
export type RouteUse =
  | { tools: readonly string[]; named?: (body: Record<string, unknown>) => string | null; flow?: true }
  | { server: string }
  | { asks: string; of: readonly string[] }
  | { none: string };

const tools = (...names: readonly string[]): RouteUse => ({ tools: names });
/** The bot's own switch for connected apps and the apps it may use are the route's to read. */
const ASKS_FOR_APP: RouteUse = { asks: "COMPOSIO_MANAGE_CONNECTIONS", of: ["composio", OWN_APPS_SERVER] };
const CARD_TOOLS = ["create_options_card", "show_widget", "show_draft", "show_html"] as const;

/** One line for each method of each route above, or scripts/testing/internal-route-ratchet.test.ts fails and lists it. */
export const ROUTE_USES: Readonly<Record<string, RouteUse>> = {
  "POST hook": { none: "the engine reports its own turn here; nothing is done for the bot" },
  "POST tool-result": { none: "the engine's own proxy keeps a long result here" },
  "POST tool-timing": { none: "the engine's own proxy reports how long a tool took" },
  "GET tool-result": tools("tool_result_read"),
  "POST options-card": {
    tools: CARD_TOOLS,
    // A connected server's own app, reported by the gate in front of that server.
    named: ({ tool }) => tool === "mcp_app" ? null : typeof tool === "string" ? tool : "create_options_card",
  },
  "POST attach-file": tools("attach_file"),
  "POST voice-note": tools("send_voice_note"),
  "POST speech/generate": tools("generate_speech"),
  "POST images/generate": tools("generate_image"),
  "POST images/edit": tools("edit_image"),
  "POST videos/generate": tools("generate_video"),
  "POST helpers/decide": tools("decide"),
  "POST helpers/extract": tools("extract"),
  "POST what-changed": tools("what_changed"),
  "GET waits": tools("list_waits"),
  "POST waits": tools("wait_until"),
  "POST waits/cancel": tools("cancel_wait"),
  "POST check-backs": tools("check_back"),
  "GET notifications": tools("list_unread_notifications"),
  "POST notifications/read": tools("mark_notifications_read"),
  "POST thread-title": tools("rename_thread"),
  "GET engine-limits": tools("usage_limits"),
  "GET models": tools("list_models"),
  "GET skills": tools("skills_list"),
  "GET skill-read": tools("skill_read"),
  "GET mcp-servers": tools("mcp_server"),
  "POST mcp-servers": tools("mcp_server"),
  "GET triggers": tools("list_triggers"),
  "GET trigger-events": tools("list_trigger_events"),
  "POST trigger-requests": {
    tools: ["create_trigger", "manage_trigger"],
    named: ({ action }) => action === "create" ? "create_trigger" : "manage_trigger",
  },
  "POST event-channel": tools("event_flow"),
  "POST channel-event": tools("channel_event"),
  "POST x/search": tools("x_search"),
  "POST x/user-posts": tools("x_user_posts"),
  "POST x/post": tools("x_post"),
  "POST x/profile": tools("x_profile"),
  "POST research/search": tools("research_search"),
  "POST research/endpoint": tools("research_endpoint"),
  "POST research/call": tools("research_call"),
  "GET agents": { tools: ["list_bots"], flow: true },
  "GET rooms": tools("list_rooms"),
  "GET room-targets": tools("list_room_targets"),
  "GET threads": tools("list_threads"),
  "POST threads": tools("start_thread"),
  "POST threads/:id/close": tools("close_thread"),
  "POST main-thread": tools("set_main_thread"),
  "GET folders": tools("chat_folders"),
  "POST folders": tools("chat_folders"),
  "POST folders/move": tools("chat_folders"),
  "GET session-search": tools("session_search"),
  "GET session-read": tools("session_read"),
  "GET assignment-status": { tools: ["assignment_status"], flow: true },
  "GET team-setup-catalog": tools("list_team_setup", "group_setup"),
  "GET team-library": tools("list_team_library"),
  "POST coordinate-bots": tools("coordinate_bots"),
  "POST retry-thread": tools("retry_thread"),
  "POST post-to-thread": tools("post_to_thread"),
  "POST post-to-room": tools("post_to_room"),
  "POST people/message": tools("message_person"),
  "POST bursts": tools("burst"),
  "POST agent-links": tools("agent_link"),
  "POST page-links": tools("page_links"),
  "POST messenger": tools("messenger"),
  "POST write-first": tools("write_first"),
  "POST group-connections": tools("group_connections"),
  "GET lines": tools("lines"),
  "POST line-act": tools("line_act"),
  "POST demands": tools("demands"),
  "GET studio": tools("studio"),
  "POST studio": tools("studio"),
  "POST connectors/mcp": { none: "the route reads the bot's apps and its tool selection itself, by service and tool (connector-gate.ts)" },
  "POST connectors/request": ASKS_FOR_APP,
  "POST connectors/find": ASKS_FOR_APP,
  "POST email/mcp": { server: "email" },
  "POST data/mcp": { server: "data" },
  "POST browser/mcp": { server: "browser" },
  "POST computer/mcp": { server: "computer" },
  "POST connection-requests": tools("request_connection"),
  "POST request-credential": tools("request_credential"),
  "POST request-sign-in": tools("request_sign_in"),
  "POST fill-login": tools("fill_login"),
  "POST skill-burgers/run": tools("run_workflow"),
  "POST skill-burgers/resume": tools("run_workflow"),
  "POST skill-burgers/edit": tools("workflow_edit"),
  "POST skill-burgers/undo": tools("workflow_edit"),
  "POST mcp-http/:kind": { none: "transport alone: each call behind it comes back to a route here and is asked there" },
  "POST mcp-call": { none: "it only answers whether a person's own server may be called; the call runs in the turn's own process" },
  "POST pages/publish": tools("publish_page"),
  "POST pages/unpublish": tools("unpublish_page"),
  "POST apps/publish": {
    tools: ["publish_app", "check_app_hosting"],
    named: ({ action }) => action === "status" ? "check_app_hosting" : "publish_app",
  },
  "POST create-bot": tools("create_bot", "group_setup"),
  "POST create-room": tools("create_room"),
  "POST manage-room": tools("manage_room"),
  "POST team-memory": tools("propose_team_memory"),
  "POST bot-deletion-requests": tools("propose_bot_deletion"),
  "POST team-setup-requests": {
    tools: ["propose_team_setup", "group_setup"],
    named: ({ plan }) => plan && typeof plan === "object" && "org" in plan ? "group_setup" : "propose_team_setup",
  },
  "POST profile-requests": tools("propose_profile"),
  "POST model-requests": tools("propose_model"),
  "POST app-settings": tools("app_settings"),
  "POST share": tools("share"),
  "POST skills/stage": tools("skill_manage"),
  "POST memory": tools("memory_update"),
  "POST memory/log": tools("memory_log"),
  "POST vm-exec": tools("vm_exec"),
  "GET computer/select": tools("select_computer"),
  "POST computer/select": tools("select_computer"),
  "POST computer/journal": { none: "the computer's own proxy writes down the steps it already took" },
  "GET computer-control": { none: "it only tells the computer's own proxy whether a person has taken control" },
  "POST cloud-computer/reset": tools("reset_cloud_computer"),
};

/** What a route is part of; undefined for one nobody declared, and then the call is refused. */
export const internalUseOf = (method: string, route: Pick<InternalRoute, "path">): RouteUse | undefined => {
  const key = `${method} ${route.path.slice(ROOT.length)}`;
  return Object.hasOwn(ROUTE_USES, key) ? ROUTE_USES[key] : undefined;
};
