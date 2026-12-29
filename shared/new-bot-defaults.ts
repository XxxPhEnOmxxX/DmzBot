import type { WireBot } from "./wire";
import type { RoutineInput } from "./routines";
import type { ConnectionId } from "./connections";
import type { ToolScope } from "./tool-scope";

/** Data shared by the default template and an individual creation draft. */
export type BotDefaultsProfile = Partial<Pick<WireBot,
  "name" | "title" | "description" | "soul" | "notifications" | "avatarId" | "avatarUrl" | "avatarCrop" | "avatarZoom" | "avatarFocusX" | "avatarFocusY" |
  "mascotBody" | "mascotFaceColor" | "mascotBodyColor" | "mascotMaterial" | "color" | "voice" | "voicePlaybackRate" | "speakReplies" | "replyStyle" | "lightPeerTurns" | "modelSelection" |
  "cloudBackend" | "autoStartVps" | "approvalMode" | "alwaysAllow" |
  "composio" | "browser" | "voiceNotes"
>> & {
  mascotExpression?: string | null;
  computer?: WireBot["computer"] | null;
  cwd?: string | null;
  browserProfile?: string | null;
  mcpServers?: string[] | null;
  toolScope?: ToolScope | null;
  connectorTools?: WireBot["connectorTools"] | null;
  parkDirectMessages?: boolean;
  helperModel?: boolean;
  /** null or absent: follows the installation's `tts.everyReply`. */
  voiceNoteEveryReply?: boolean | null;
};

export type BotRoutineTemplate = Omit<RoutineInput, "botId" | "target" | "groupId" | "resultsThreadId">;
export interface BotSkillTemplate {
  name: string;
  description: string;
  source: string;
  text: string;
  enabled: boolean;
  warnings: string[];
}
export interface NewBotDefaults {
  profile: BotDefaultsProfile;
  memory: Record<string, string>;
  skills: BotSkillTemplate[];
  routines: BotRoutineTemplate[];
  /** What a new bot is to have connected; saving without it keeps the saved list. */
  connections?: ConnectionId[];
}
