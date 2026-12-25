// What a call to an internal route takes when its body, or the conversation it comes from, decides it (ADR 0012): the lines
// of server/identity/internal-route-permissions.ts marked `body`. Each rule follows the HTTP route that does the same for
// a person, so a bot never gets past what its person could do on the screen. A body the route itself refuses to read asks
// for no more than the line did, or for the least the route ever takes.
import { reachesPastTheBot } from "../bot-responsibility.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { botFieldsNeedTrust } from "../identity/trust-fields.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";
import { memberBotPatchViolation } from "../request-auth.ts";
import { listSkills } from "../skills.ts";
import { readTeamSetupPlan } from "../team-setup-requests.ts";
import { isOrgPlan } from "../org-setup-requests.ts";
import { parseTriggerRequest } from "../trigger-tools.ts";

/** A permission, or the right to edit that bot: owning it or `bots.manage` (turn-authority.ts). Every one is asked for. */
/** `room`: bots.manage, or being someone who reads that room, whose memory this turn writes (2026-12-17-28). */
export type BodyNeed = Permission | { edits: string } | { manages: string } | { room: string };
export interface BodyTurn {
  botId: string;
  threadId: string;
  generation?: string;
  actor?: string;
}
export interface BodyNeedsDeps {
  triggerKind(id: string): "schedule" | "app" | "webhook";
  /** What an app_settings call takes (server/app-settings/host.ts). */
  settingNeeds(body: Record<string, unknown>, turn: BodyTurn): readonly Permission[];
  mcpServers(): Record<string, unknown> | undefined;
  /** The person a conversation is theirs alone; null for a room's and for the bot's common one. */
  conversationOwner(threadId: string): string | null;
  section(botId: string): string | undefined;
  /** Whether an automation began this turn (turn-actor.ts). */
  automationTurn?(turn: BodyTurn): boolean;
  /** The person asking their own bot in their own conversation (server-turn.ts), else null. */
  ownBot(turn: BodyTurn): string | null;
  /** Whether a skill of this name is the team library's, which reaches other bots. */
  teamSkill(botId: string, name: string): boolean;
  /** The room whose memory this turn may write as one of its readers (room-memory.ts); null for every other layer. */
  ownRoom?(turn: BodyTurn): string | null;
}
type Body = Record<string, unknown>;
type Rule = (body: Body, turn: BodyTurn) => readonly BodyNeed[];

const SHARE = new Map<unknown, Permission>([
  ["publish", "publish.create"], ["publish_to_repo", "publish.create"],
  ["import", "bots.create"],
  ["export", "bots.manage"],
]);

const asBody = (value: unknown): Body => (value && typeof value === "object" && !Array.isArray(value) ? value as Body : {});
const named = (value: unknown): string | undefined => (typeof value === "string" ? value.trim() : "") || undefined;

/** Whether this skill_manage call is only about the skills on all of the person's bots: exactly the calls
 * skills-for-all-bots-host.ts takes, which then asks for the bot's owner. `patch` is an update by then. */
function onAllBots(body: Body, botId: string): boolean {
  if (body.skills !== undefined || body.changes !== undefined) return false;
  if (body.action === "create" || body.action === "import") return body.all_bots === true;
  if (body.action !== "update" && body.action !== "patch" && body.action !== "delete") return false;
  const name = named(body.skill_name);
  return body.all_bots === true || listSkills(botId).some((skill) => skill.name === name && skill.allBots === true);
}

const OWN_SKILL_ACTIONS: ReadonlySet<unknown> = new Set(["create", "update", "patch", "delete", "import", "batch", "rename"]);
/** Whether this skill_manage call changes this bot's own skills and no one else's: never a teammate's, never the team
 * library's. */
function ownSkills(body: Body, botId: string, team: (botId: string, name: string) => boolean): boolean {
  if (body.changes !== undefined || !OWN_SKILL_ACTIONS.has(body.action)) return false;
  return [body, ...(Array.isArray(body.skills) ? body.skills.map(asBody) : [])].every((item) =>
    item.changes === undefined && [item.skill_name, item.new_name].every((name) => !named(name) || !team(botId, named(name)!)));
}

/** What these fields of a bot take beyond the right to edit it, as PATCH /api/bots/:id asks. */
/** `bot`: the one being edited; a new bot has none. */
function beyondEditing(fields: Body, bot?: string): BodyNeed[] {
  // An added rule is a change to the instructions.
  const { soulAppend: _added, ...settings } = fields;
  const managing: BodyNeed = bot !== undefined && !reachesPastTheBot(settings) ? { manages: bot } : "bots.manage";
  return [...(memberBotPatchViolation(settings, "edit") ? [managing] : []), ...(botFieldsNeedTrust(settings) ? ["bots.trust" as const] : [])];
}

export function createBodyNeeds(deps: BodyNeedsDeps) {
  /** A program the server starts is trust in a bot; an address is only a connector. */
  const runsProgram = (body: Body): boolean => {
    if (body.command !== undefined) return true;
    if (body.action === "add") return body.url === undefined;
    const servers = deps.mcpServers() ?? {}, name = String(body.name);
    if (!Object.hasOwn(servers, name)) return false;
    const stored = parseStoredMcpServer(name, servers[name]);
    return !stored.ok || !isRemoteMcpServer(stored.server);
  };
  const ownLayer = (turn: BodyTurn) => turn.actor !== undefined && deps.conversationOwner(turn.threadId) === turn.actor;
  /** The asker's own layer, or their room's; the bot's common notes and anyone else's take bots.manage. */
  const notes = (turn: BodyTurn): readonly BodyNeed[] => {
    if (ownLayer(turn)) return [];
    const room = deps.ownRoom?.(turn);
    return room ? [{ room }] : ["bots.manage"];
  };
  const editing: Rule = (body, turn) => {
    const target = named(body.forBotId) ?? turn.botId;
    return [{ edits: target }, ...beyondEditing(asBody(body.changes), target)];
  };

  /** A way in from outside made by tool in an automation's run takes bots.manage as well, until the mandate decides it. */
  const wiring = (turn: BodyTurn): readonly BodyNeed[] => (deps.automationTurn?.(turn) ? ["webhooks.create", "bots.manage"] : ["webhooks.create"]);

  const rules = new Map<string, Rule>(Object.entries({
    "bot-deletion-requests": (body) => [{ manages: named(body.targetBotId) ?? "" }],
    "trigger-requests": (body, turn) => {
      const request = parseTriggerRequest(body, deps.triggerKind);
      if (!request.ok) return [];
      // Answering what waits is the responsible's, whatever their profile creates (host/pending-tool.ts).
      const action = request.kind === "schedule" ? request.proposal.action : request.operation.action;
      if (action === "allow" || action === "deny") return [];
      return request.kind === "schedule" ? ["routines.create"] : wiring(turn);
    },
    "app-settings": (body, turn) => deps.settingNeeds(body, turn),
    "mcp-servers": (body) => (body.action === "list" ? []
      : body.action === "release_address" || body.action === "withdraw_address" ? ["agents.network"]
      : ["connectors.manage", ...(runsProgram(body) ? ["bots.trust" as const] : [])]),
    "event-channel": (body, turn) => (["change", "turn_on", "pause", "delete"].includes(String(body.action)) ? wiring(turn) : []),
    "share": (body) => [SHARE.get(body.action) ?? "bots.manage"],
    "profile-requests": editing,
    "model-requests": editing,
    "team-setup-requests": (body, turn) => {
      // A plan about groups asks no permission of its own: the structure answers who may (internal-org.ts).
      if (isOrgPlan(body.plan)) return [];
      const plan = readTeamSetupPlan(body.plan);
      if (!plan) return ["bots.create"];
      return [...(plan.newTeams.length ? ["bots.manage" as const] : []), ...plan.operations.flatMap((operation): BodyNeed[] => {
        if (operation.action === "update") return [{ edits: operation.botId }, ...beyondEditing(operation.fields, operation.botId)];
        // A new bot joins the department of the bot that makes it unless told otherwise.
        const { section, ...fields } = operation.fields;
        const elsewhere = section !== undefined && section !== (deps.section(turn.botId)?.trim() ?? "");
        return ["bots.create", ...beyondEditing(elsewhere ? operation.fields : fields)];
      })];
    },
    // `prefer` goes into the About me of the person whose own words began the work, wherever it is said.
    "memory": (body, turn) => (body.action === "prefer" ? [] : notes(turn)),
    "memory/log": (_body, turn) => notes(turn),
    "skills/stage": (body, turn) => (onAllBots(body, turn.botId) || (deps.ownBot(turn) !== null && ownSkills(body, turn.botId, deps.teamSkill)) ? [{ edits: turn.botId }] : ["bots.manage"]),
    "skill-burgers/edit": (_body, turn) => (deps.ownBot(turn) !== null ? [] : ["bots.manage"]),
    "skill-burgers/undo": (_body, turn) => (deps.ownBot(turn) !== null ? [] : ["bots.manage"]),
  } satisfies Record<string, Rule>).map(([path, rule]) => [`/api/internal/${path}`, rule]));

  /** Null for a route without a rule. */
  return (path: string, body: unknown, turn: BodyTurn): readonly BodyNeed[] | null => rules.get(path)?.(asBody(body), turn) ?? null;
}
