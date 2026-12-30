// What a turn of a messenger's group may call (spec 2026-12-27-96, section 5), whoever the engine's session was opened for.
// Security invariants: anyone there writes to the model, so nothing is let through by what the model says; what is not
// named here is refused, and the refusal is the same for everybody, so it tells nobody who has an account.
import type { ActionClass } from "../../shared/action-class.ts";
import { internalRuleOf } from "../identity/internal-route-permissions.ts";
import type { GroupTool } from "../identity/messenger-groups.ts";

/** "open": any turn there. "connection": by the mark of the connection it calls (`mayInGroup`). */
export type GroupRoute = "open" | "connection" | "closed";
const all = (rule: GroupRoute, method: "GET" | "POST", ...paths: readonly string[]): Record<string, GroupRoute> => Object.fromEntries(paths.map((path) => [`${method} ${path}`, rule]));

/** Every internal route. A new one fails its test until someone says which it is. */
export const GROUP_ROUTES: Readonly<Record<string, GroupRoute>> = {
  // What carries the turn itself: the tools behind it call the routes here, and each is asked.
  ...all("open", "POST", "hook", "tool-result", "tool-timing", "mcp-http/:kind"), ...all("open", "GET", "tool-result"),
  // What the bot knows in common.
  ...all("open", "GET", "skills", "skill-read"),
  // The notes of the group's own line. Any other memory is closed to such a line where it is written (line-writes.ts).
  ...all("open", "POST", "memory"),
  // It asks by itself for each call, by the mark and by who asked.
  ...all("open", "POST", "group-connections"),
  ...all("connection", "POST", "mcp-call", "connectors/mcp"),

  // Other conversations, bots, rooms and people.
  ...all("closed", "GET", "agents", "assignment-status", "folders", "lines", "notifications", "room-targets", "rooms", "session-read", "session-search", "threads", "waits"),
  ...all("closed", "POST", "agent-links", "bursts", "channel-event", "coordinate-bots", "demands", "folders", "folders/move", "line-act", "main-thread", "messenger", "notifications/read", "people/message",
    "post-to-room", "post-to-thread", "retry-thread", "thread-title", "threads", "threads/:id/close", "what-changed"),
  // The server, the bot and whatever starts by itself.
  // The structure is changed for a person at their own conversation, never because a group asked.
  ...all("closed", "GET", "studio"), ...all("closed", "POST", "studio"),
  ...all("closed", "GET", "engine-limits", "mcp-servers", "models", "team-library", "team-setup-catalog", "trigger-events", "triggers"),
  ...all("closed", "POST", "app-settings", "bot-deletion-requests", "check-backs", "create-bot", "create-room", "event-channel", "manage-room", "mcp-servers", "memory/log", "model-requests", "profile-requests",
    "skill-burgers/edit", "skill-burgers/resume", "skill-burgers/run", "skill-burgers/undo", "skills/stage", "team-memory", "team-setup-requests", "trigger-requests", "waits", "waits/cancel"),
  // Commands, files, the browser and the computer.
  ...all("closed", "GET", "computer-control", "computer/select"),
  ...all("closed", "POST", "attach-file", "browser/mcp", "cloud-computer/reset", "computer/journal", "computer/mcp", "computer/select", "fill-login", "vm-exec"),
  // Mail, data, searches, what is made and what is published: no mark names them.
  ...all("closed", "POST", "apps/publish", "connectors/find", "connectors/request", "data/mcp", "email/mcp", "helpers/decide", "helpers/extract", "images/edit", "images/generate", "page-links", "pages/publish",
    "pages/unpublish", "research/call", "research/endpoint", "research/search", "share", "speech/generate", "videos/generate", "voice-note", "write-first", "x/post", "x/profile", "x/search", "x/user-posts"),
  // What only a person at the web answers.
  ...all("closed", "POST", "connection-requests", "options-card", "request-credential", "request-sign-in"),
};

/** In a conversation with someone outside who is answered only about a matter (spec 2026-12-27-97, section 4): what carries
 * the turn, and the one tool that reports back or says the message is about something else. */
export const MATTER_ROUTES: ReadonlySet<string> = new Set(["GET tool-result", "POST hook", "POST mcp-http/:kind", "POST messenger", "POST tool-result", "POST tool-timing"]);

export function routeInMatter(method: string, path: string): boolean {
  const line = internalRuleOf(method, path);
  return line !== null && MATTER_ROUTES.has(`${method} ${line.path.slice("/api/internal/".length)}`);
}

export function routeInGroup(method: string, path: string): GroupRoute {
  const line = internalRuleOf(method, path), key = line && `${method} ${line.path.slice("/api/internal/".length)}`;
  return key !== null && Object.hasOwn(GROUP_ROUTES, key) ? GROUP_ROUTES[key]! : "closed";
}

/** Whose words began the turn: one linked person who may use this bot, someone else in the group, or nobody. */
export type GroupReach = { person: string } | { outsider: true } | { nobody: true };
export interface GroupCallOf {
  bot: string;
  connection: string;
  tool: string;
  /** What it does now (server/action-class.ts); null is reading. */
  cls: ActionClass | null;
  /** The bot's own connection, and not one a person lends their turns. */
  own: boolean;
}
/** `ask`: it waits for the yes of who asked, outside the group. "done-only": whatever it answers, the bot is told that it was
 * done, or that it was not. */
export type GroupAnswer = { ok: true; ask: boolean; result: "full" | "done-only" } | { ok: false; text: string };

export const NOT_IN_GROUP = "Not done: this can't be done in this group. Say only that, and do not try another way.";

/** `reach` null: it could not be told. `tools`: the marks of the group, read at the call. */
export function mayInGroup(reach: GroupReach | null, tools: readonly GroupTool[], { bot, connection, tool, cls, own }: GroupCallOf): GroupAnswer {
  const marked = reach !== null && "person" in reach && own ? tools.find((one) => one.bot === bot && one.connection === connection) : undefined;
  if (!marked || (cls === null && (marked.mark !== "read-act" || !marked.reads.includes(tool)))) return { ok: false, text: NOT_IN_GROUP };
  return { ok: true, ask: cls !== null, result: marked.mark === "act" ? "done-only" : "full" };
}
