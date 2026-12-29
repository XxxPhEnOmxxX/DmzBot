// Security: the one place that says what a call does, for every gate and for the automation mandate (ADRs 0021 and 0022).
// null is reading, organising or answering in the conversation itself, and asks nothing. Whatever is not recognised as
// that is a write.
//
// Contract for the gates:
// - post_to_room is always "send-pay": the class cannot tell the turn's own room from another. The gate lets its own
//   through.
// - A batch of connected-app calls gets its strongest class. A gate that asks about each one expands it with
//   connectorCallsIn and calls once per item.
// - Handing work to another agent is null here: the request goes through askPeer (ADR 0021), not through a class.
// - Commands, files and clicks of the engine, the browser and the computer are not classified ("native" in ADR 0021): the
//   gate does not call this for them, and if it does they are writes.
import type { ActionClass } from "../shared/action-class.ts";
import { isConnectedAppsServer } from "../shared/own-apps.ts";
import { isReadOnlyAction } from "../shared/connector-scopes.ts";
import { actionTokens, connectorCallsIn, isOutboundTool, isReadOnlyTool } from "../shared/outbound.ts";

type Answer = ActionClass | null;
/** One class for every call of a tool, or one for each of its actions. */
type Rule = Answer | { byAction: Readonly<Record<string, Answer>> };

export interface ClassOfCall {
  tool: string;
  /** The MCP server the tool belongs to: DmzBot's own ("agents", "email", "data", "browser", "computer") or any other. */
  server?: string;
  args: unknown;
  threadId: string;
  /** What a person decided for this tool (`pickOverride`). */
  override?: ActionClass | "read";
  /** What the server says about its own tool (MCP annotations). */
  declared?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}

/** The automation's reclassification wins over the class saved on the MCP server. */
export function pickOverride(automation: ClassOfCall["override"], savedOnServer: ClassOfCall["override"]): ClassOfCall["override"] {
  return automation ?? savedOnServer;
}

const every = (answer: Answer, ...names: string[]): Record<string, Rule> => Object.fromEntries(names.map((name) => [name, answer]));
const by = (actions: Record<string, Answer>): Rule => ({ byAction: actions });
const actions = (answer: Answer, ...names: string[]): Record<string, Answer> => Object.fromEntries(names.map((name) => [name, answer]));

const AGENTS: Record<string, Rule> = {
  // Reading.
  ...every(null, "tool_result_read", "list_room_targets", "assignment_status", "list_bots", "usage_limits", "list_rooms", "list_threads",
    "list_models", "list_team_setup", "list_team_library", "what_changed", "trigger_info", "list_waits", "skill_read", "skills_list",
    "session_search", "list_unread_notifications", "x_search", "research_search", "research_endpoint", "research_call", "decide",
    "extract", "check_app_hosting", "lines"),
  // Answering in the conversation, asking the person, organising.
  ...every(null, "attach_file", "show_widget", "show_draft", "show_html", "send_voice_note", "generate_image", "edit_image",
    "generate_video", "generate_speech", "create_options_card", "request_connection", "request_credential", "request_sign_in", "wait_until", "cancel_wait",
    "check_back", "rename_thread", "set_main_thread", "chat_folders", "close_thread", "mark_notifications_read", "select_computer",
    // A channel has no step that sends anything out: the event only wakes a bot or changes the subject.
    "channel_event"),
  // Work between bots: what each of them then does is gated where it happens.
  ...every(null, "coordinate_bots", "start_thread", "burst", "run_workflow", "retry_thread",
    // It reaches only a conversation with the same audience as the turn's (server/index.ts, startedHere).
    "post_to_thread"),

  ...every("send-pay", "message_person", "post_to_room", "write_first"),
  ...every("write", "memory_log", "line_act", "propose_profile", "propose_model", "propose_team_setup", "group_setup", "studio", "create_bot", "fill_login", "publish_page"),
  // A shell command: the gates treat it as native; listed so it is never free.
  vm_exec: "write",
  ...every("delete", "delete_trigger", "unpublish_page", "propose_bot_deletion", "reset_cloud_computer"),

  publish_app: by({ publish: "send-pay", delete: "delete" }),
  // Public links (ADR 0026): what opens or widens one counts as sending; seeing and taking down ask nothing.
  page_links: by({ ...actions(null, "list", "remove", "switch_off"), ...actions("send-pay", "switch_on", "set_validity"), new_address: "write" }),
  share: by({ export: null, publish: "send-pay", publish_to_repo: "send-pay", import: "write" }),
  // supersede strikes the old entry through and keeps it, so it changes memory without deleting.
  memory_update: by({ ...actions("write", "append", "replace", "supersede", "prefer"), ...actions("delete", "remove", "forget") }),
  propose_team_memory: by({ save: "write", forget: "delete" }),
  // What the bot itself owes is organising. "elsewhere" is one in another line (host/held-actions.ts).
  demands: by({ ...actions(null, "list", "read", "open", "update", "close", "same", "assign", "take", "link", "undo"), elsewhere: "write" }),
  // The route decides what of it goes: "elsewhere" is all but passing on the conversation the turn answers (host/held-actions.ts).
  messenger: by({ ...actions(null, "transfer", "stop_messages", "report", "off_matter"), elsewhere: "write" }),
  // Each call waits by itself for the yes of who asked (host/messenger-group-call.ts).
  group_connections: by(actions(null, "list", "call")),
  trigger: by(actions("write", "create", "update", "pause", "resume", "run_now", "take", "allow", "deny")),
  event_flow: by({ ...actions(null, "guide", "list", "read", "test", "sample"), ...actions("write", "change", "turn_on", "pause"), delete: "delete" }),
  workflow_edit: by(actions("write", "add_case", "remove_case", "set_when", "undo")),
  skill_manage: by({ ...actions("write", "create", "update", "patch", "rename", "import", "enable", "disable", "batch"), teammates: "grant-access", delete: "delete" }),
  mcp_server: by({ ...actions(null, "list", "tools"), ...actions("write", "classify", "add", "update", "enable", "disable", "restart", "test", "sign_in", "sign_out"), remove: "delete", ...actions("grant-access", "release", "withdraw", "release_address", "withdraw_address") }),
  app_settings: by({
    ...actions(null, "find", "get", "places", "about", "doctor", "theme", "theme_history", "show_card"),
    ...actions("write", "set", "set_theme", "add_theme_asset", "undo_theme"),
  }),
  // Links between agents (ADR 0023): making, accepting, widening and resuming give access (the class cannot tell a
  // narrowing limit apart); seeing and cutting ask nothing. A link's own yes is given in conversation, never on a card.
  agent_link: by({ ...actions(null, "list", "refuse", "pause", "end"), ...actions("grant-access", "invite", "accept", "limit", "resume", "settings") }),
  manage_room: by({ ...actions("write", "rename", "set_bulletin", "new_thread"), ...actions("grant-access", "create", "add_members", "remove_members", "set_members") }),
};

const EMAIL: Record<string, Rule> = {
  ...every(null, "EMAIL_LIST_MAILBOXES", "EMAIL_LIST_MESSAGES", "EMAIL_SEARCH_MESSAGES", "EMAIL_READ_MESSAGE"),
  EMAIL_SEND_MESSAGE: "send-pay",
  EMAIL_SAVE_DRAFT: "write",
  // By its role argument, below: moving to the trash is how mail is deleted.
  EMAIL_MOVE_MESSAGES: "write",
};

/** DmzBot's own analysis area: nothing here writes to a system outside it. */
const DATA: Record<string, Rule> = every(null, "data_load", "data_describe", "data_sql", "data_show", "data_export");

/** Looking at a page. Acting on one is not classified, so it is left to the fallback. */
const BROWSER: Record<string, Rule> = every(null, ...[
  "status", "open", "navigate", "snapshot", "read", "screenshot", "scroll", "hover", "wait", "tabs", "close",
  "get_url", "get_title", "get_text", "back", "forward", "reload", "wait_ms", "wait_for_selector", "wait_for_text", "wait_for_load",
  "tab_new", "tab_list", "tab_switch", "tab_close", "tools_profiles",
].map((name) => `agent_browser_${name}`));

const COMPUTER: Record<string, Rule> = every(null, "screenshot", "get_screen_size", "exec_status");

const OWN: Readonly<Record<string, Record<string, Rule>>> = { agents: AGENTS, email: EMAIL, data: DATA, browser: BROWSER, computer: COMPUTER };

function ownRule(server: string | undefined, tool: string): Rule | undefined {
  const tables = server === undefined ? Object.values(OWN) : Object.hasOwn(OWN, server) ? [OWN[server]!] : [];
  return tables.find((table) => Object.hasOwn(table, tool))?.[tool];
}

/** The actions a tool of DmzBot's own is classified by: null when one class covers it, undefined when it is not listed. */
export function declaredActions(server: string, tool: string): string[] | null | undefined {
  const rule = ownRule(server, tool);
  if (rule === undefined) return undefined;
  return rule !== null && typeof rule === "object" ? Object.keys(rule.byAction) : null;
}

const field = (args: unknown, name: string): unknown => (args && typeof args === "object" ? (args as Record<string, unknown>)[name] : undefined);

/** `group_setup` (Q771): putting a person in or out, or raising what a group gives, is access; so is putting its bots to work. */
function groupsClass(operations: unknown[]): ActionClass {
  const found = operations.map((one): ActionClass => {
    const op = field(one, "op");
    if (op === "archive_group") return "delete";
    return op === "add_person" || op === "remove_person" || op === "activate_unit" || field(one, "level") === "chat" ? "grant-access" : "write";
  });
  return STRENGTH.find((one) => found.includes(one)) ?? "write";
}

function ownClass(rule: Rule, tool: string, args: unknown): Answer {
  if (tool === "group_setup") {
    const operations = field(args, "operations");
    return Array.isArray(operations) && operations.some((one) => !["get_group_context", "get_group_defaults"].includes(String(field(one, "op")))) ? groupsClass(operations) : null;
  }
  if (tool === "studio") { const operations = field(args, "operations"); return Array.isArray(operations) && operations.length ? "write" : null; }
  // Asking for a public link is asking to send the page out; the person still confirms the link itself.
  if (tool === "publish_page" && field(args, "visibility") === "public") return "send-pay";
  if (tool === "EMAIL_MOVE_MESSAGES" && field(args, "role") === "trash") return "delete";
  if (rule === null || typeof rule !== "object") return rule;
  const action = field(args, "action");
  return typeof action === "string" && Object.hasOwn(rule.byAction, action) ? rule.byAction[action]! : "write";
}

/** Strongest first: what a batch gets. */
const STRENGTH: readonly ActionClass[] = ["delete", "grant-access", "send-pay", "write"];
const DELETE_WORDS = new Set(["DELETE", "REMOVE", "DESTROY", "PURGE", "TRASH", "ERASE", "DROP", "WIPE", "UNPUBLISH"]);
const ACCESS_WORDS = new Set(["MEMBER", "MEMBERS", "PERMISSION", "PERMISSIONS", "ROLE", "ROLES", "ACCESS", "COLLABORATOR", "COLLABORATORS"]);
const ACCESS_VERBS = new Set(["ADD", "REMOVE", "SET", "UPDATE", "CREATE", "DELETE"]);

/** A tool of a server or app DmzBot knows nothing about: what it declares, then what it is called. */
function namedClass(name: string, declared: ClassOfCall["declared"], reads = isReadOnlyTool): Answer {
  const destructive = declared?.destructiveHint === true;
  if (!destructive && (declared?.readOnlyHint === true || reads(name))) return null;
  const words = actionTokens(name);
  const has = (set: ReadonlySet<string>) => words.some((word) => set.has(word));
  if (words.includes("GRANT") || words.includes("REVOKE") || (has(ACCESS_VERBS) && has(ACCESS_WORDS))) return "grant-access";
  // The verb in front first: DELETE_POST deletes a post, it does not post.
  if (DELETE_WORDS.has(words[0] ?? "")) return "delete";
  if (isOutboundTool(name)) return "send-pay";
  return has(DELETE_WORDS) ? "delete" : "write";
}

/** Whether these arguments name somebody to invite: a list or an address under `attendees`, `invitees` or `guests`, not a
 * limit or a switch about them. The app then writes to that person, whatever the tool is called. */
const invitesSomeone = (args: unknown): boolean => Object.entries(args && typeof args === "object" ? args : {})
  .some(([name, value]) => /attendee|invitee|guest/i.test(name)
    && (typeof value === "string" ? value.trim() !== "" : typeof value === "object" && value !== null && Object.keys(value).length > 0));

function connectedAppsClass(tool: string, args: unknown, declared: ClassOfCall["declared"]): Answer {
  const found = connectorCallsIn(tool, args).map(({ slug, arguments: given }) => {
    // Code nobody can read may do anything: it is treated as a send.
    if (slug === "COMPOSIO_PROXY_EXECUTE") return "send-pay";
    // An app's slug names the app first: read it as the bot's connection scope does.
    const cls = namedClass(slug, declared, (name) => isReadOnlyAction(name));
    return cls === "write" && invitesSomeone(given) ? "send-pay" : cls;
  });
  return STRENGTH.find((one) => found.includes(one)) ?? null;
}

/** An engine may name a tool with its server in front. */
function split(tool: string, server: string | undefined): { tool: string; server: string | undefined } {
  const prefixed = /^mcp__(.+?)__(.+)$/.exec(tool) ?? /^mcp_(agents|email|data|browser|computer|composio|own_apps)_(.+)$/.exec(tool);
  return prefixed ? { server: prefixed[1]!, tool: prefixed[2]! } : { server, tool };
}

/** A tool of a person's own server, whatever it is called: a name copying one of DmzBot's, or a connector's, buys nothing. */
export const classOfOwnServerTool = (server: string, tool: string, declared: ClassOfCall["declared"]): ActionClass | null =>
  namedClass(`mcp__${server}__${tool}`, declared);

export function classOf(call: ClassOfCall): ActionClass | null {
  if (call.override) return call.override === "read" ? null : call.override;
  const { server, tool } = split(call.tool, call.server);
  if ((server !== undefined && isConnectedAppsServer(server)) || tool.startsWith("COMPOSIO_")) return connectedAppsClass(tool, call.args, call.declared);
  const rule = ownRule(server, tool);
  if (rule !== undefined) return ownClass(rule, tool, call.args);
  if (server !== undefined && Object.hasOwn(OWN, server)) return "write";
  return namedClass(server === undefined ? tool : `mcp__${server}__${tool}`, call.declared);
}
