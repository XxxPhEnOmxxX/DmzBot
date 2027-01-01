import type { CapabilityId } from "../../shared/capabilities.ts";
import { DEFER_TOOLS_ENV } from "./agents-claude-defer.ts";
import { toolsOffFromEnv } from "../../shared/tool-groups.ts";

// The DMZ_* switches the harness gives the agents proxy, read into the profile agents-catalog.ts lists tools for.

/** Which tools a conversation is shown, the same on every one of its turns. Presentation only: the server still
 * authenticates and scopes every call. */
export interface CatalogProfile {
  skillAuthoring: boolean;
  /** Skill Burgers are on here: run_workflow and workflow_edit are mounted. Absent means on. */
  skillBurger?: boolean;
  sharedComputers: boolean;
  voiceNotes: boolean;
  /** A voice can speak here (the bot's, the app's, or this computer's own default): generate_speech is mounted. Absent means off. */
  speech?: boolean;
  /** A treg key or a Cloud plan's research credential is held and this bot's research switch is on: x_search is mounted.
   * Absent means off. */
  xResearch?: boolean;
  /** As xResearch, and research works for that credential (the person's treg key, or a plan whose relay has research
   * on): research_search, research_endpoint and research_call are mounted too. Absent means off. */
  research?: boolean;
  memoryEnabled?: boolean;
  /** The section's lead bot; the server refuses lead-only tools to every other bot. */
  chief: boolean;
  /** A group's coordinator that is no lead: `chief` is set too. */
  coordinator?: boolean;
  /** The engine keeps tools behind a search until they are needed. */
  deferred?: boolean;
  /** The server lets a lead change its teammates' skills (skill_manage action teammates). Absent means it does. */
  teammateSkills?: boolean;
  /** The bot's person manages a group (or holds `org.manage`): `group_setup` is listed. */
  org?: boolean;
  /** A person's main bot in server mode: `studio` is listed. Absent means off. */
  studio?: boolean;
  /** Only for Watcher's own tool. Never written into a schema: a list that names its bot can't share a prompt cache with other bots. */
  botId: string;
  /** A Team Cloud: message_person is mounted. */
  team?: boolean;
  /** The person's DmzBot with a lead's powers: its notification tools are mounted. */
  dmzbot?: boolean;
  /** A direct chat whose bot may pick where it works (Works on is not Off and no team computer is its own): select_computer
   * is mounted, and the harness refuses a pick on any turn but a person's own message. */
  computerSelection?: boolean;
  /** This server can give a bot a Local VM: a supported container runtime is installed on the host.
   * Absent means it can. */
  localVm?: boolean;
  /** No computer is connected to this bot and its group shares none: no computer tool is mounted. */
  noComputer?: boolean;
  /** A room's thread: the wait tools are not mounted, since a room holds no wait. */
  room?: boolean;
  /** A conversation of an entry channel that takes events from its bot: channel_event is mounted. Absent means off. */
  channelEvents?: boolean;
  /** One line of work for each thing the bot works on (`features.singleLine`): lines, line_act and demands are mounted. Absent means off. */
  lines?: boolean;
  /** Someone writes in this conversation by a messenger: the messenger tool is mounted. Absent means off. */
  messenger?: boolean;
  /** The person of this conversation has a channel of their own on this bot, where strangers leave messages. */
  messagesLeft?: boolean;
  /** A person may have this bot write first to someone outside: write_first is mounted. Absent means off. */
  writeFirst?: boolean;
  /** One of those ways takes approved templates: write_first says so. */
  writeFirstTemplates?: boolean;
  /** The conversation is of a messenger's group: only what is on a closed list is mounted. Absent means off. */
  messengerGroup?: boolean;
  /** It is the work of a trigger of that group, which may also ask to speak there. */
  messengerSpeak?: boolean;
  /** Someone outside is answered there only about a matter: one tool is mounted. Absent means off. */
  messengerMatter?: boolean;
  imageGeneration?: boolean;
  /** A video provider's key is saved: generate_video is mounted. Absent means off. */
  videoGeneration?: boolean;
  /** A cloud computer can be had here (Boat), so reset_cloud_computer is mounted. Today this flag (DMZ_MEETINGS) switches
   *  on the cloud computer; its name changes in step 5 of 2026-12-14-26, with configuration and deploy. */
  meetings?: boolean;
  /** The plan's included app hosting reaches this server: publish_app is mounted. */
  appHosting?: boolean;
  /** An app-event service is there: the trigger tools offer app_event. Absent means it is. */
  appEvents?: boolean;
  /** The bot can use an MCP server of the person's own: mcp_server also lists and classifies its tools. */
  ownMcp?: boolean;
  /** The capabilities this bot's person turned off: none of their tools is mounted. */
  toolsOff?: readonly CapabilityId[];
}

/** Everything is off unless the harness says "1". */
export function catalogProfileFromEnv(env: NodeJS.ProcessEnv): CatalogProfile {
  return {
    skillAuthoring: env.DMZ_SKILL_AUTHORING_ENABLED === "1",
    skillBurger: env.DMZ_SKILL_BURGER !== "0",
    sharedComputers: env.DMZ_SHARED_COMPUTERS_ENABLED === "1",
    voiceNotes: env.DMZ_VOICE_NOTES === "1",
    speech: env.DMZ_SPEECH === "1",
    xResearch: env.DMZ_X_RESEARCH === "1",
    research: env.DMZ_RESEARCH === "1",
    memoryEnabled: env.DMZ_MEMORY_ENABLED !== "0",
    chief: env.DMZ_TEAM_TOOLS === "1",
    ...(env.DMZ_COORDINATOR === "1" ? { coordinator: true, deferred: env[DEFER_TOOLS_ENV] === "1" } : {}),
    teammateSkills: env.DMZ_TEAMMATE_SKILLS !== "0",
    org: env.DMZ_ORG === "1",
    studio: env.DMZ_STUDIO === "1",
    botId: env.DMZ_BOT_ID ?? "",
    team: env.DMZ_TEAM_PEOPLE === "1",
    dmzbot: env.DMZ_DMZBOT_TOOLS === "1",
    computerSelection: env.DMZ_COMPUTER_SELECTION === "1",
    localVm: env.DMZ_LOCAL_VM !== "0", ...(env.DMZ_NO_COMPUTER === "1" ? { noComputer: true } : {}),
    room: env.DMZ_ROOM === "1",
    channelEvents: env.DMZ_CHANNEL_EVENTS === "1",
    lines: env.DMZ_LINES === "1",
    messenger: env.DMZ_MESSENGER === "1" || env.DMZ_MESSENGER === "both", messagesLeft: env.DMZ_MESSENGER === "left" || env.DMZ_MESSENGER === "both",
    writeFirst: env.DMZ_WRITE_FIRST === "1" || env.DMZ_WRITE_FIRST === "templates", writeFirstTemplates: env.DMZ_WRITE_FIRST === "templates",
    messengerGroup: env.DMZ_MESSENGER_GROUP === "1" || env.DMZ_MESSENGER_GROUP === "trigger",
    messengerSpeak: env.DMZ_MESSENGER_GROUP === "trigger",
    messengerMatter: env.DMZ_MESSENGER_MATTER === "1",
    imageGeneration: env.DMZ_IMAGE_GENERATION === "1",
    videoGeneration: env.DMZ_VIDEO_GENERATION === "1",
    meetings: env.DMZ_MEETINGS === "1",
    appHosting: env.DMZ_APP_HOSTING === "1",
    appEvents: env.DMZ_APP_EVENTS !== "0",
    ownMcp: env.DMZ_OWN_MCP === "1",
    toolsOff: toolsOffFromEnv(env.DMZ_TOOLS_OFF),
  };
}
