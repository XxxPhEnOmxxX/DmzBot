// A copy of a bot, made by the server from the bot as it stands (POST /api/bots { copyOf }): whoever copies may not be sent
// all of it. Security invariant: a copy never starts with more than its source has, nor with more than whoever copies may
// give, and it is never on disk or on a screen without its limits, which are written before its first save.
import { approvalModeFor } from "../shared/approval-mode.ts";
import { type BotAccess, visibilityFromAccess } from "../shared/bot-access.ts";
import { botOwner } from "../shared/bot-owner.ts";
import type { Permission } from "../shared/identity/permissions.ts";
import type { BotVisibility, ClosedInCopy } from "../shared/wire.ts";
import { validateBotCwd } from "./bot-cwd.ts";
import { accessOf, storedVisibility } from "./bot-visibility.ts";
import type { BotRecord, RETIRED_FIELDS } from "./store.ts";

/** How a copy treats a field:
 * - `same`: as the source has it, absent included;
 * - `trust`: as the source has it for who holds `bots.trust`; anyone else's copy works on no computer;
 * - `ruled`: decided field by field in `copiedRecord`;
 * - `new`: the copy's own from its creation, as any new bot's;
 * - `left`: what the source was given, did or belongs to, which the copy starts without. */
type Treatment = "same" | "trust" | "ruled" | "new" | "left";

/** Every field of a bot, but those dropped as a bot is read. A new one does not compile until it says here how a copy treats it. */
export const COPY_TREATMENT = {
  // What it may do.
  approvalMode: "ruled", autoApprove: "ruled", alwaysAllow: "ruled", approvalGrant: "left",
  connections: "ruled", toolScope: "same", toolsOff: "same", toolsOn: "same", capabilityProfile: "same",
  composio: "same", connectorTools: "same", connectorScopes: "same", mcpServers: "same", outbound: "same", phoneApps: "same",
  browser: "same", browserProfile: "ruled", recordBrowserSteps: "same", networkAllow: "same",
  helperModel: "same", memoryEnabled: "same", memoryUpkeep: "same", memoryLearnAboutMe: "same",
  voiceNotes: "same", xResearch: "same", teamFilesEdit: "same", managerLimits: "same",
  // Where it works.
  computer: "trust", cloudBackend: "trust", autoStartVps: "trust", vpsAlias: "trust", localVm: "trust", cwd: "trust",
  // Who sees it and who answers for it.
  visibility: "ruled", access: "ruled", onlyPeopleAdded: "left", yourAccess: "left", yourManage: "left", unitShared: "left",
  unitPlusPeople: "left", settingsOnly: "left", createdBy: "new", reportsTo: "left", unitId: "left", unitSubgroups: "left",
  // Who it is and how it answers.
  name: "new", title: "same", description: "same", soul: "same", soulHash: "new", soulDrift: "left", notifications: "same",
  modelSelection: "same", imageModelSelection: "same", fallback: "same", memoryModel: "same", liveOverride: "ruled",
  replyStyle: "same", lightPeerTurns: "same", parkDirectMessages: "same", cacheKeepWarm: "same", checkWork: "same", followUps: "same",
  speakReplies: "same", voiceNoteEveryReply: "same",
  avatarUrl: "same", avatarCrop: "same", avatarZoom: "same", avatarFocusX: "same", avatarFocusY: "same", lastImageCrop: "same",
  // Its own, so two bots are told apart by their look and their voice.
  color: "new", mascotExpression: "new", mascotBody: "new", mascotFaceColor: "new", mascotBodyColor: "new", mascotMaterial: "new",
  avatarId: "new", voice: "left", voicePlaybackRate: "left", liveVoice: "left",
  // Its conversations, its state and what was installed or assigned on it.
  id: "new", threadId: "new", tasks: "new", resumeCursors: "new", createdAt: "new", unread: "new",
  mainThreadId: "left", mainThreadChoice: "left", mainThreadKept: "left", newThreadModel: "left", threadCounts: "left", projects: "left",
  waitingForTeammates: "left", rewound: "left", pinned: "left", pinnedMessageId: "left", hidden: "left", movedTo: "left",
  busy: "left", activity: "left", defaultBot: "left", sidebarHidden: "left", welcomed: "left",
  playbooks: "left", installedPackage: "left", packageBase: "left",
  assignedSkills: "left", lastProfileRequestId: "left", lastTeamSetupReceipt: "left",
} as const satisfies Record<Exclude<keyof BotRecord, (typeof RETIRED_FIELDS)[number]>, Treatment>;

export interface Copier {
  /** Their key, who the copy belongs to; null for a caller that is no person. */
  person: string | null;
  may(permission: Permission): boolean;
  /** Whether this key names someone with an active account here. */
  active(key: string): boolean;
  /** Whether a browser profile by this id is still here. */
  browserProfile(id: string): boolean;
}

const fieldsOf = (treatment: Treatment) =>
  (Object.keys(COPY_TREATMENT) as (keyof typeof COPY_TREATMENT)[]).filter((field) => COPY_TREATMENT[field] === treatment);
const SAME = fieldsOf("same"), TRUST = fieldsOf("trust");

/** The people the source is shared with, each at the level they have there, and its owner to chat with. A bot open to
 * everyone gives a copy private to whoever makes it, as any new bot is. */
function audience(source: BotRecord, copier: Copier): { access: BotAccess; visibility: BotVisibility } {
  const access: BotAccess = { everyone: "none", people: {} };
  if (storedVisibility(source.visibility) !== "everyone") {
    const owner = botOwner(source);
    const people = { ...(owner ? { [owner]: "chat" as const } : {}), ...accessOf(source).people };
    for (const [entry, level] of Object.entries(people)) {
      if (entry !== copier.person && copier.active(entry)) access.people[entry] = level;
    }
  }
  return { access, visibility: visibilityFromAccess(access, copier.person) };
}

/** What the new bot's record takes from `source` before its first save, and what of the source's it could not be given. */
export function copiedRecord(source: BotRecord, copier: Copier): { record: Partial<BotRecord>; closed: ClosedInCopy[] } {
  const closed: ClosedInCopy[] = [], trusted = copier.may("bots.trust");
  const record: Partial<BotRecord> = {};
  // Absent is said too: a copy starts with nothing the source goes without, whatever a new bot is given.
  for (const field of SAME) Object.assign(record, { [field]: structuredClone(source[field]) });

  // Having a computer is given with trust, whichever it is.
  const connected = source.connections;
  record.connections = connected?.filter((one) => trusted || one !== "computer");

  // An unset level is the server's own default, which any new bot starts at.
  const grant = source.approvalGrant?.threadOnly ? undefined : source.approvalGrant;
  if (source.approvalMode !== undefined || source.autoApprove === true || grant) {
    const level = approvalModeFor({ approvalMode: source.approvalMode, autoApprove: source.autoApprove, approvalGrant: grant });
    // Custom is never set as a bot is made.
    const given = level === "custom" || (level === "full" && !trusted) ? "ask" : level;
    if (given !== level) closed.push("approvalMode");
    Object.assign(record, { approvalMode: given, autoApprove: given === "auto" });
  }
  if (source.alwaysAllow?.length) {
    if (trusted) record.alwaysAllow = [...source.alwaysAllow];
    else closed.push("alwaysAllow");
  }

  const folder = source.cwd === undefined ? null : validateBotCwd(source.cwd);
  if (trusted) {
    for (const field of TRUST) Object.assign(record, { [field]: structuredClone(source[field]) });
    if (folder && !folder.ok) {
      record.cwd = undefined;
      closed.push("folderGone");
    }
  } else {
    // Which machine "automatic" means rests on the fields below, so without them the copy works on none.
    const placed = TRUST.some((field) => field !== "cwd" && source[field] !== undefined && source[field] !== false);
    if (placed) record.computer = "off";
    if ((placed && source.computer !== "off") || connected?.includes("computer")) closed.push("computer");
    if (source.cwd !== undefined) closed.push("cwd");
  }

  if (source.browserProfile === "guest" || (source.browserProfile && copier.browserProfile(source.browserProfile))) record.browserProfile = source.browserProfile;
  if (source.liveOverride) {
    if (copier.may("providers.manage")) record.liveOverride = structuredClone(source.liveOverride);
    else closed.push("liveOverride");
  }
  return { record: { ...record, ...audience(source, copier) }, closed };
}
