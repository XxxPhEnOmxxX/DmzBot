import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import { TOOL_LIMIT_ENV } from "../tool-count-limit.ts";
import { TOOL_SCHEMA_PROFILE_ENV } from "../tool-schema-profile.ts";
import { DEFER_TOOLS_ENV } from "./agents-claude-defer.ts";

/** The settings the harness gives the agents MCP server, and the only ones a request may carry over HTTP. */
export const AGENTS_MCP_ENV = ["DMZ_BOT_ID", "DMZ_THREAD_ID", "DMZ_EXTERNAL_RUNTIME", "DMZ_TEAM_TOOLS",
  "DMZ_SKILL_AUTHORING_ENABLED", "DMZ_SKILL_BURGER", "DMZ_MEMORY_ENABLED", "DMZ_SHARED_COMPUTERS_ENABLED", "DMZ_VOICE_NOTES", "DMZ_SPEECH",
  "DMZ_X_RESEARCH", "DMZ_RESEARCH", "DMZ_TEAM_PEOPLE", "DMZ_DMZBOT_TOOLS", "DMZ_COORDINATOR", "DMZ_ORG", "DMZ_STUDIO", "DMZ_COMPUTER_SELECTION", "DMZ_ROOM", "DMZ_CHANNEL_EVENTS", "DMZ_LINES", "DMZ_MESSENGER", "DMZ_WRITE_FIRST", "DMZ_MESSENGER_GROUP", "DMZ_MESSENGER_MATTER", "DMZ_IMAGE_GENERATION", "DMZ_VIDEO_GENERATION", "DMZ_MEETINGS", "DMZ_APP_HOSTING", "DMZ_APP_EVENTS", "DMZ_OWN_MCP", "DMZ_TOOLS_OFF", "DMZ_LOCAL_VM", "DMZ_NO_COMPUTER", "DMZ_TEAMMATE_SKILLS", TOOL_BRIDGE_ENV, TOOL_LIMIT_ENV,
  // A conversation that answers a link lists only these (server/host/agent-link-turns.ts).
  "DMZ_ONLY_TOOLS",
  // The engine's schema profile: the URL form carries it as the stdio proxy's environment does.
  TOOL_SCHEMA_PROFILE_ENV,
  // Claude's deferred catalog: the URL form carries it as the stdio proxy's environment does.
  DEFER_TOOLS_ENV] as const;
