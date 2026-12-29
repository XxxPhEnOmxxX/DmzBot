/** What a bot can do, in the pieces a person turns off together. Data only: the server cuts the tools by it and the app
 * names them. Turning one off only narrows a bot; it never gives it anything. */
export const CAPABILITY_IDS = [
  "memory", "data", "pages", "automations", "teamwork", "conversations", "skill-authoring", "setup",
  "credentials", "cards", "images", "voice", "email", "research", "files", "web", "subagents",
] as const;
export type CapabilityId = (typeof CAPABILITY_IDS)[number];

export interface Capability {
  /** How the server names it to the bot or the person in English. */
  label: string;
  /** Its tools on the agents server. Their other names are in agents-tool-names.ts. */
  tools: readonly string[];
  /** Whole MCP servers (turn integrations) it stands for. */
  servers?: readonly ("data" | "email")[];
  /** The engine's own tools it stands for, by Claude's names. `leavesOut` says which engines can go without them. */
  natives?: readonly string[];
  /** Capabilities that do less without this one. Only ever a warning. */
  weakens?: readonly CapabilityId[];
}

export const CAPABILITIES: Readonly<Record<CapabilityId, Capability>> = {
  memory: { label: "Memory", tools: ["memory_update", "memory_log"] },
  data: { label: "Data and extraction", tools: ["extract", "decide"], servers: ["data"], weakens: ["pages"] },
  pages: { label: "Pages and apps", tools: ["show_html", "publish_page", "unpublish_page", "page_links", "publish_app", "check_app_hosting", "share"], weakens: ["data"] },
  automations: { label: "Routines and waits", tools: ["trigger_info", "trigger", "delete_trigger", "wait_until", "list_waits", "cancel_wait", "check_back", "event_flow"] },
  teamwork: {
    label: "Work between bots",
    tools: ["coordinate_bots", "assignment_status", "list_bots", "list_rooms", "list_room_targets", "post_to_room", "manage_room", "burst", "message_person", "agent_link"],
  },
  conversations: {
    label: "Conversations and search",
    tools: ["list_threads", "close_thread", "rename_thread", "set_main_thread", "chat_folders", "start_thread", "post_to_thread", "retry_thread",
      "session_search", "what_changed", "list_unread_notifications", "mark_notifications_read"],
  },
  "skill-authoring": { label: "Skill writing", tools: ["skills_list", "skill_manage", "run_workflow", "workflow_edit"] },
  setup: {
    label: "Settings and team setup",
    tools: ["app_settings", "mcp_server", "propose_profile", "propose_model", "list_models", "usage_limits", "create_bot", "list_team_setup",
      "list_team_library", "propose_team_setup", "group_setup", "studio", "propose_bot_deletion", "propose_team_memory"],
  },
  credentials: { label: "Credentials and sign-ins", tools: ["request_credential", "request_sign_in", "fill_login"] },
  cards: { label: "Cards and forms", tools: ["show_widget", "show_draft", "create_options_card"] },
  images: { label: "Images and video", tools: ["generate_image", "edit_image", "generate_video"] },
  voice: { label: "Voice", tools: ["send_voice_note", "generate_speech"] },
  email: { label: "Email", tools: [], servers: ["email"] },
  research: { label: "Research", tools: ["x_search", "research_search", "research_endpoint", "research_call"] },
  files: {
    label: "Terminal and files",
    tools: [],
    // The whole family: without Read alone, Claude Code offers Glob and Grep in its place. TaskStop only ends what Bash and Monitor start.
    natives: ["Bash", "Read", "Edit", "Write", "Glob", "Grep", "NotebookEdit", "Monitor", "EnterWorktree", "ExitWorktree", "TaskStop"],
  },
  web: { label: "Web", tools: [], natives: ["WebSearch", "WebFetch"] },
  subagents: { label: "Subagents", tools: [], natives: ["Agent", "SendMessage"] },
};

/** The engines that run a turn without some of their own tools when asked, and which. Another engine's stay whatever a
 * person turns off, and that must be said rather than promised. Codex takes the cut too (drivers/codex-guest.ts) and
 * enters here only once a real turn has shown that it holds and changes nothing else (T1 of 2026-12-27-89). */
const LEFT_OUT_BY = new Map<string | undefined, readonly CapabilityId[]>([["claudeAgent", ["files", "web", "subagents"]]]);

/** Whether a turn on this engine can go without `id`: always when its tools are ours. */
export const leavesOut = (driverKind: string | undefined, id: CapabilityId): boolean =>
  !CAPABILITIES[id].natives || LEFT_OUT_BY.get(driverKind)?.includes(id) === true;
