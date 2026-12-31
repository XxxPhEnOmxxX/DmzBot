import { createHash } from "node:crypto";
import { botOwner } from "../shared/bot-owner.ts";
import { z } from "zod";
import { soulDiffLines } from "../shared/line-diff.ts";
import { newId, type ModelSelection } from "./contracts.ts";
import { parseBotProfilePatch } from "./bot-profile.ts";
import { profileSnapshot } from "./profile-revision.ts";
import { recordProfileChange, type HistoryActor } from "./profile-versions.ts";
import { validateBotCwd } from "./bot-cwd.ts";
import { UNDO_STALE, type DirectApply } from "./direct-apply.ts";
import type { NewBotApproval } from "./new-bot-defaults.ts";
import { harnessCapabilityLines, type DriverCapabilities } from "./harness-capabilities.ts";
import { MAX_MCP_SERVERS_TOTAL, mcpServerNameError } from "./mcp-registry.ts";
import { userError } from "./user-errors.ts"; import type { RequestAuth } from "./request-auth.ts";
import { redactSecretsInText } from "./redact.ts"; import { teamPowers } from "./team-powers.ts"; import { defaultBotRefusal } from "./default-bot.ts";
import type { BotRecord, OptionCardData } from "./store.ts"; import { outsideAuthorityReason, setupChangeCovered } from "./peer-roster.ts";
import { holdsTeamTools, manages, managesSetup, OUTSIDE_BRANCH } from "./unit-lead.ts";
import { dataCleanupOn } from "./data/cleanup.ts";
import { appsComeByGrant } from "./inherited-apps.ts";
import { CONNECTION_IDS, type ConnectionId } from "../shared/connections.ts";
import type { ServerLists } from "./host/team-setup-reach.ts";
import type { NewBotMissing, TeamSetupFields, TeamSetupOperation, TeamSetupRequest, TeamSetupGroup, TeamSetupResult, TeamSetupUndo } from "../shared/team-setup.ts";

const FIELD_LABELS: Record<string, string> = { name: "Name", title: "Title", description: "Description", cwd: "Working folder", connections: "Connections asked for", model: "Bot model" };
const modelSelectionText = (selection: ModelSelection) =>
  `${selection.instanceId}/${selection.model}${selection.variant ? ` (variant ${selection.variant})` : " (no variant)"}${selection.effort ? ` (effort ${selection.effort})` : ""}`;
/** One setup may edit a whole group at once (a model switch, an added rule), but each new bot still needs a close review. */
const MAX_SETUP_BOTS = 40;
const MAX_NEW_BOTS = 8;
const fieldsSchema = z.object({
  name: z.string().optional(), title: z.string().optional(), description: z.string().optional(), soul: z.string().optional(),
  soulAppend: z.string().trim().min(1).optional(),
  cwd: z.string().optional(),
  modelSelection: z.object({ instanceId: z.string().trim().min(1), model: z.string().trim().min(1), effort: z.string().optional(), variant: z.string().optional() }).strict().optional(),
  mcpServers: z.array(z.string()).max(MAX_MCP_SERVERS_TOTAL, `Select at most ${MAX_MCP_SERVERS_TOTAL} MCP servers.`).optional(),
  connections: z.array(z.enum(CONNECTION_IDS as [ConnectionId, ...ConnectionId[]])).optional(),
  model: z.string().trim().min(1).max(80).optional(),
}).strict();
/** The card says which execution permission a plan changes when it changes a bot's MCP servers. */
const touchesMcp = (request: TeamSetupRequest) => request.operations.some((operation) => operation.fields.mcpServers !== undefined);
const planSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  operations: z.array(z.discriminatedUnion("action", [
    z.object({ action: z.literal("create"), key: z.string().trim().min(1).max(80), fields: fieldsSchema }).strict(),
    z.object({ action: z.literal("update"), botId: z.string().min(1).max(128), fields: fieldsSchema }).strict(),
  ])).min(1).max(MAX_SETUP_BOTS, `Review at most ${MAX_SETUP_BOTS} bots in one setup`),
}).strict();

/** The plan as `submit` reads it; null for one it refuses. */
export const readTeamSetupPlan = (plan: unknown) => planSchema.safeParse(plan).data ?? null;

/** The keys the object at `path` takes; undefined below the levels a call spells out. */
function takenKeys(path: readonly PropertyKey[]): string | undefined {
  const last = path.at(-1);
  if (last === "fields") return Object.keys(fieldsSchema.shape).join(", ");
  if (last === "modelSelection") return "instanceId, model, effort, variant";
  if (path.length === 2 && path[0] === "operations") return "action, key (create) or botId (update), fields";
  return path.length ? undefined : Object.keys(planSchema.shape).join(", ");
}

/** The first problem with where it is, so a model shown only a shortened schema can still correct its call. A wrong or
 * missing value names what the object it belongs in (or, for fields and modelSelection, the object itself) takes. */
function planProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid team setup";
  const where = issue.path.length ? `${issue.path.map(String).join(".")}: ` : "";
  const keys = issue.code === "unrecognized_keys" ? takenKeys(issue.path)
    : issue.code === "invalid_union" || issue.code === "invalid_type" ? takenKeys(issue.path) ?? takenKeys(issue.path.slice(0, -1)) : undefined;
  const gone = issue.code === "unrecognized_keys" && issue.keys.includes("chiefOfStaff")
    ? " A bot is no longer made a lead: a group's coordinator is set in Groups (set_coordinator in group_setup)." : "";
  return `${where}${issue.message}${keys ? `. It takes ${keys}.` : ""}${gone}`;
}

export class TeamSetupError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status = 400, code?: string) { super(message); this.status = status; this.code = code; }
}

/** The words of the bot's page for a change that takes managing connections, naming the field and no bot. */
function closedTo(field: string) {
  const { error, errorKey, errorParams } = userError("serverError.bot.connectionsClosed", { field });
  return Object.assign(new TeamSetupError(error, 403), { errorKey, errorParams });
}

/** Without `fields` (deletions) any drift cancels; with them it pins only the before-values the card showed, and authority is re-checked at confirm. */
export function teamSetupRevision(bot: BotRecord, fields?: TeamSetupFields): string {
  if (fields === undefined) {
    return createHash("sha256").update(JSON.stringify({
      ...profileSnapshot(bot), modelSelection: bot.modelSelection,
      hidden: Boolean(bot.hidden),
      approvalMode: bot.approvalMode, autoApprove: bot.autoApprove, approvalGrant: bot.approvalGrant,
      receipt: bot.lastTeamSetupReceipt?.requestId,
    })).digest("hex");
  }
  const snapshot = profileSnapshot(bot);
  const scope: Record<string, unknown> = {};
  if (fields.name !== undefined) scope.name = snapshot.name;
  if (fields.title !== undefined) scope.title = snapshot.title;
  if (fields.description !== undefined) scope.description = snapshot.description;
  if (fields.soul !== undefined) scope.soul = snapshot.soul;
  if (fields.modelSelection !== undefined) scope.modelSelection = bot.modelSelection;
  if (fields.mcpServers !== undefined) scope.mcpServers = bot.mcpServers ?? null;
  return createHash("sha256").update(JSON.stringify(scope)).digest("hex");
}

interface SetupStore {
  bots: BotRecord[];
  bot(id: string): BotRecord | null | undefined;
  messagesFor(threadId: string): Array<{ id: string; role?: string; card?: OptionCardData }>;
  appendMessage(threadId: string, message: { role: "bot"; kind: "options"; card: OptionCardData; from?: { botId: string; name: string; color: string } }): { id: string };
  patchMessage(threadId: string, messageId: string, patch: { card: OptionCardData }): unknown;
  applyTeamSetup(request: TeamSetupRequest, approval?: NewBotApproval): TeamSetupResult;
  patchBot(id: string, patch: Partial<BotRecord>): unknown;
}

interface Options {
  store: SetupStore;
  hasAuthority(from: BotRecord, target: BotRecord): boolean;
  canPersist(botId: string, threadId: string): { ok: true } | { ok: false; status: number; error: string };
  validateModel(selection: ModelSelection, current?: BotRecord): string | null;
  targetBusy(botId: string, sourceThreadId?: string): boolean;
  /** The approval level the saved New bot defaults give a new bot, if they set one this setup may use. */
  newBotApproval?(): NewBotApproval | undefined;
  /** For tests: whether a new bot reaches apps by grant alone (inherited-apps.ts, which answers when absent). */
  appsByGrant?(): boolean;
  /** What of `asked` a new bot is born with (host/born-host.ts). Without it, a new bot is born with no connection. */
  born?(creatorId: string, threadId: string, asked: readonly ConnectionId[], draft: BotRecord, model?: string): { connected: ConnectionId[]; missing: NewBotMissing[] };
  /** The bot model of this id, when there is one (bot-models.ts). */
  botModel?(id: string): { kind: string } | undefined;
  /** A new bot is missing these. */
  /** `model`: the bot model that brought them. */
  missed?(botId: string, items: NewBotMissing["item"][], model?: string): void;
  /** Why who asked may no longer put a new bot in the group; null when they may. */
  groupRefusal?(group: TeamSetupGroup): string | null;
  /** A bot was made in the group: the structure and the trail learn it. */
  groupPlaced?(group: TeamSetupGroup, bot: { id: string; name: string }): void;
  /** A bot is about to be made: what `from` have outside their records (skills switched off, usage cap) holds for it too. */
  limitsBeside?(from: readonly string[], botId: string): void;
  /** Null only where the owner confirms on a card (direct-apply.ts). */
  autoApply?(botId: string, threadId: string): DirectApply | null;
  driverCapabilities?(instanceId: string): DriverCapabilities | undefined;
  validateChange?(before: BotRecord, fields: TeamSetupFields): void;
  /** Why this MCP server cannot be given to this bot (unknown, or another bot's own); null when it can. */
  mcpServerProblem?(name: string, botId: string): string | null;
  /** Whether this server of the company is released to this bot (ADR 0025). One that is not is left out of its list. */
  mcpServerReleased?(name: string, botId: string): boolean;
  /** What a plan may open, by who asked for it and by who answers or undoes it (host/team-setup-reach.ts). */
  reach?: { asked(request: TeamSetupRequest): string | null; answered(auth: RequestAuth, request: TeamSetupRequest): string | null; told(threadId: string, botIds: readonly string[]): boolean; recorded(request: TeamSetupRequest, auth: RequestAuth | undefined, lists: ServerLists): void };
  maxBots: number;
  ownsThread(botId: string, threadId: string): boolean;
  /** `request` only for a reviewed deletion; Undo of a creation deletes without one. */
  deleteBot(botId: string, revalidate: () => void, request?: TeamSetupRequest): Promise<void>;
  /** Why deleting this bot would be refused now, as a person's hold reaches it; null when it would not. */
  deletionRefusal(botId: string): string | null;
}

type RequestFrom = { botId: string; name: string; color: string };
type SetupArgs = { botId: string; threadId: string; plan: unknown; from?: RequestFrom; group?: TeamSetupGroup; copyFromBotId?: string };
type DeletionArgs = { botId: string; threadId: string; targetBotId: string; reason: string; from?: RequestFrom };
/** Server-only invocation lease. Never saved on a request or approval card. */
type SubmitAuthority = { canCommit?: () => boolean };

type NotReleased = { botId: string; mcpServers: string[] };

/** Names asked for one bot and not kept in its list, added to that bot's line. */
function noteLeftOut(into: NotReleased[], botId: string, asked: unknown, kept: unknown): void {
  if (!Array.isArray(asked) || !Array.isArray(kept)) return;
  const out = [...new Set(asked as string[])].filter((name) => !kept.includes(name));
  if (out.length) into.push({ botId, mcpServers: out });
}

export class TeamSetupRequestService {
  private readonly resolving = new Set<string>();
  /** The names a plan lost when it was read, by the request it made: never stored (setup-card-view.ts). */
  private readonly leftOut = new WeakMap<TeamSetupRequest, NotReleased[]>();
  private readonly options: Options;
  constructor(options: Options) { this.options = options; }

  private requester(botId: string): BotRecord {
    const lead = this.options.store.bot(botId);
    if (!lead || lead.hidden || !holdsTeamTools(lead)) throw new TeamSetupError("Only a group's coordinator or DmzBot can propose team setup", 403);
    return lead;
  }

  /** A lead's rule over `target`, and for a group's coordinator its branch (unit-lead.ts). */
  private may(lead: BotRecord, target: BotRecord, over: typeof manages = manages): boolean {
    return over(lead, target, (from, to) => this.options.hasAuthority(from, to));
  }

  private outside(lead: BotRecord, target: BotRecord): TeamSetupError {
    return new TeamSetupError(teamPowers(lead) ? outsideAuthorityReason(lead, target) : OUTSIDE_BRANCH, 403);
  }

  private requesterScope(request: TeamSetupRequest): TeamSetupFields | undefined {
    if (request.deletion) return undefined;
    const scope: TeamSetupFields = {};
    for (const operation of request.operations) if (operation.botId === request.botId) Object.assign(scope, operation.fields);
    return scope;
  }

  private fields(input: z.infer<typeof fieldsSchema>, current?: BotRecord): TeamSetupFields {
    const { modelSelection, cwd: rawCwd, mcpServers, connections, model, ...profile } = input;
    const safe = Object.fromEntries(Object.entries(profile).map(([key, value]) => [key, redactSecretsInText(value!)]));
    const parsed = parseBotProfilePatch(safe, true);
    if (!parsed.ok) throw new TeamSetupError(parsed.error);
    const result: TeamSetupFields = { ...parsed.patch };
    if (connections !== undefined) {
      if (current) throw new TeamSetupError("An existing bot's connections are changed with connect_bot and disconnect_bot, not here");
      result.connections = [...new Set(connections)];
    }
    if (model !== undefined) {
      // The personal one makes nobody's bot on request.
      const found = current ? undefined : this.options.botModel?.(model);
      if (!found || found.kind === "personal") throw new TeamSetupError("model is a bot model (new, or a ready bot), only for a new bot; the AI model goes in modelSelection");
      result.model = model;
    }
    if (rawCwd !== undefined) {
      if (current) throw new TeamSetupError("A working folder can only be chosen when creating a bot; propose_profile changes it later");
      const checked = validateBotCwd(rawCwd);
      if (!checked.ok) throw new TeamSetupError(checked.error);
      result.cwd = checked.cwd ?? "";
    }
    if (modelSelection) {
      const selection = modelSelection as ModelSelection;
      const error = this.options.validateModel(selection, current);
      if (error) throw new TeamSetupError(error);
      result.modelSelection = selection;
    }
    if (mcpServers !== undefined) {
      if (!current) throw new TeamSetupError("MCP servers can only be chosen for an existing bot; a new bot starts with the lead's apps");
      const names = [...new Set(mcpServers)];
      for (const name of names) {
        const problem = mcpServerNameError(name) ?? this.options.mcpServerProblem?.(name, current.id) ?? null;
        if (problem) throw new TeamSetupError(`MCP server ${JSON.stringify(name)}: ${problem}`);
      }
      result.mcpServers = this.releasedOf(current, names);
    }
    return result;
  }

  private validate(request: TeamSetupRequest, confirming: boolean, immediate = false): void {
    const lead = this.requester(request.botId);
    const refused = request.group && (this.options.groupRefusal ? this.options.groupRefusal(request.group) : "Groups are not available here.");
    if (refused) throw new TeamSetupError(refused, 403);
    if (!this.options.ownsThread(request.botId, request.threadId)) throw new TeamSetupError("The requesting conversation no longer exists", 409);
    if (immediate && !this.grant(request)) throw new TeamSetupError("This conversation can no longer apply team setup on its own; ask the owner", 409);
    if (confirming && !immediate && !this.options.store.messagesFor(request.threadId).some((message) => message.card?.requestId === request.requestId && !message.card.answered && !message.card.dismissed)) throw new TeamSetupError("This setup card is no longer pending", 409);
    if (confirming && teamSetupRevision(lead, this.requesterScope(request)) !== request.requesterRevision) throw new TeamSetupError("The lead's settings changed. This setup was cancelled; review a new proposal.", 409);
    const targets = new Set<string>();
    const projected = this.options.store.bots.map((bot) => ({ id: bot.id, name: bot.name, unitId: bot.unitId, hidden: bot.hidden, createdBy: bot.createdBy, reportsTo: bot.reportsTo }));
    for (const operation of request.operations) {
      if (targets.has(operation.botId)) throw new TeamSetupError("A bot appears twice in the prepared setup");
      targets.add(operation.botId);
      const target = this.options.store.bot(operation.botId);
      if (operation.action === "create") {
        if (target) throw new TeamSetupError("A proposed bot already exists. Review a new proposal.", 409);
        if (!operation.fields.name?.trim() || !operation.fields.title?.trim() || !operation.fields.soul?.trim() || !operation.fields.modelSelection) throw new TeamSetupError("Each new bot needs a name, title, soul instructions, and exact model selection");
      } else {
        if (!target || target.hidden) throw new TeamSetupError("A target bot is outside this lead's authorized team", 403);
        if (!this.may(lead, target, managesSetup)) throw this.outside(lead, target);
        if (teamSetupRevision(target, operation.fields) !== operation.expectedRevision) throw new TeamSetupError(`@${target.name} changed. This setup was cancelled; review a new proposal.`, 409);
        const sourceThreadId = immediate && target.id === lead.id ? request.threadId : undefined;
        if (this.options.targetBusy(target.id, sourceThreadId) && (confirming || target.id !== lead.id)) throw new TeamSetupError(`Stop @${target.name}'s work before changing its setup`, 409);
      }
      const fields = this.fields(operation.fields, target ?? undefined);
      if (confirming && target) this.options.validateChange?.(target, fields);
      // A coordinator that is no lead puts a new bot in its own group (ADR 0033).
      if (!teamPowers(lead) && !target && request.group?.unitId !== lead.unitId) throw new TeamSetupError("A new bot goes in your group.", 403);
      const next = { id: operation.botId, name: fields.name ?? target!.name, unitId: target ? target.unitId : request.group?.unitId, hidden: false,
        createdBy: target ? target.createdBy : botOwner(lead) ?? undefined, reportsTo: target?.reportsTo };
      const at = projected.findIndex((bot) => bot.id === operation.botId);
      if (at < 0) projected.push(next); else projected[at] = next;
    }
    const creating = request.operations.filter((op) => op.action === "create").length;
    if (this.options.store.bots.length + creating > this.options.maxBots) throw new TeamSetupError("This setup exceeds the workspace bot limit", 409);
    for (const operation of request.operations) {
      const candidate = projected.find((bot) => bot.id === operation.botId)!;
      if (projected.some((bot) => bot.id !== candidate.id && !bot.hidden && bot.unitId === candidate.unitId && bot.name.trim().toLowerCase() === candidate.name.trim().toLowerCase())) throw new TeamSetupError(`@${candidate.name} already exists in that group`, 409);
    }
    if (request.deletion) {
      const target = this.options.store.bot(request.deletion.botId);
      if (!target || target.hidden || target.id === lead.id) throw new TeamSetupError("This deletion target is no longer an authorized teammate", 403);
      if (!this.may(lead, target)) throw this.outside(lead, target);
      if (target.defaultBot) throw new TeamSetupError(defaultBotRefusal(target.name), 409);
      if (teamSetupRevision(target) !== request.deletion.expectedRevision || this.options.targetBusy(target.id)) throw new TeamSetupError("The deletion target changed or is working. Review a new deletion proposal.", 409);
    }
  }

  private prepare(args: SetupArgs) {
    const parsed = planSchema.safeParse(args.plan);
    if (!parsed.success) throw new TeamSetupError(planProblem(parsed.error));
    const lead = this.requester(args.botId);
    const combined = new Map<string, typeof parsed.data.operations[number]>();
    for (const operation of parsed.data.operations) {
      const key = operation.action === "create" ? `create:${operation.key}` : `update:${operation.botId}`;
      const previous = combined.get(key);
      if (operation.fields.soul !== undefined && operation.fields.soulAppend !== undefined) throw new TeamSetupError("Use either soul or soulAppend for a bot, not both");
      // Repeated added rules for one bot all land, in order; any other repeated field keeps its last value.
      const soulAppend = [previous?.fields.soulAppend, operation.fields.soulAppend].filter(Boolean).join("\n\n") || undefined;
      combined.set(key, { ...operation, fields: { ...previous?.fields, ...operation.fields, soulAppend } });
    }
    const entries = [...combined.values()];
    if (entries.filter((operation) => operation.action === "create").length > MAX_NEW_BOTS) throw new TeamSetupError(`Review at most ${MAX_NEW_BOTS} new bots in one setup`);
    const notReleased: NotReleased[] = [];
    const operations: TeamSetupOperation[] = entries.map((operation) => {
      const target = operation.action === "update" ? this.options.store.bot(operation.botId) : undefined;
      const { soulAppend, ...requested } = operation.fields;
      if (soulAppend !== undefined) {
        if (operation.action === "create") throw new TeamSetupError("soulAppend only adds to an existing bot's instructions; give a new bot its full soul");
        if (requested.soul !== undefined) throw new TeamSetupError("Use either soul or soulAppend for a bot, not both");
        // A bot this lead may not change is never read here; validate() refuses it.
        if (target && !target.hidden && this.may(lead, target)) {
          // Re-saving runs the whole text through redaction; never let an added rule rewrite what the bot already had.
          // Check the joined text: an added rule can complete a pattern that starts in the existing instructions.
          const kept = (target.soul ?? "").trimEnd();
          const joined = kept ? `${kept}\n\n${soulAppend}` : soulAppend;
          if (!redactSecretsInText(joined).startsWith(kept)) throw new TeamSetupError(`@${target.name}'s instructions hold credential-like text; change them with a full soul instead`);
          requested.soul = joined;
        }
      }
      const fields = this.fields(requested, target ?? undefined);
      noteLeftOut(notReleased, operation.action === "update" ? operation.botId : "", requested.mcpServers, fields.mcpServers);
      return { action: operation.action, botId: operation.action === "create" ? newId() : operation.botId,
        ...(operation.action === "create" ? { threadId: newId(), ...(args.copyFromBotId ? { copyFromBotId: args.copyFromBotId } : {}) } : {}),
        fields,
        ...(target ? { expectedRevision: teamSetupRevision(target, fields) } : {}),
      };
    });
    const requesterScope: TeamSetupFields = {};
    for (const operation of operations) if (operation.botId === lead.id) Object.assign(requesterScope, operation.fields);
    const request: TeamSetupRequest = { version: 1, requestId: newId(), botId: args.botId, threadId: args.threadId,
      reason: redactSecretsInText(parsed.data.reason), createdAt: Date.now(), requesterRevision: teamSetupRevision(lead, requesterScope),
      newTeams: [], operations, ...(args.group ? { group: args.group } : {}) };
    if (notReleased.length) this.leftOut.set(request, notReleased);
    this.validate(request, false);
    return request;
  }

  private prepareDeletion(args: DeletionArgs) {
    const lead = this.requester(args.botId);
    const target = this.options.store.bot(args.targetBotId);
    if (!target) throw new TeamSetupError("That bot no longer exists", 404);
    if (!args.reason.trim() || args.reason.length > 500) throw new TeamSetupError("A deletion reason of at most 500 characters is required");
    const request: TeamSetupRequest = { version: 1, requestId: newId(), botId: args.botId, threadId: args.threadId,
      reason: redactSecretsInText(args.reason), createdAt: Date.now(), requesterRevision: teamSetupRevision(lead), newTeams: [], operations: [],
      deletion: { botId: target.id, name: target.name, expectedRevision: teamSetupRevision(target) } };
    this.validate(request, false);
    return request;
  }

  propose(args: SetupArgs) { return this.card(this.prepare(args), args.from); }
  proposeDeletion(args: DeletionArgs) { return this.card(this.prepareDeletion(args), args.from); }

  async submit(args: SetupArgs & SubmitAuthority) { return this.submitted(this.prepare(args), args); }
  async submitDeletion(args: DeletionArgs & SubmitAuthority) { return this.submitted(this.prepareDeletion(args), args); }

  /** What a bot's list already names stays; a name is added only when the server is released to it. */
  private releasedOf(bot: BotRecord, names: string[]): string[] {
    return names.filter((name) => bot.mcpServers?.includes(name) || this.options.mcpServerReleased?.(name, bot.id) !== false);
  }

  private async submitted(request: TeamSetupRequest, args: SubmitAuthority & { from?: RequestFrom }) {
    const past = this.options.reach?.asked(request);
    if (past) throw closedTo(past);
    // Told to the bot in this answer alone.
    const lost = this.leftOut.get(request), grant = this.grant(request);
    const named = lost && this.options.reach?.told(request.threadId, lost.map((one) => one.botId)) === true;
    const notReleased = lost && (named ? lost : lost.map(({ botId }) => ({ botId })));
    if (grant) return { ...await this.applyImmediately(request, args.from, args.canCommit), appliedBy: grant, ...(notReleased ? { notReleased } : {}) };
    return { ...this.card(request, args.from), applied: false, state: "pending" as const, ...(notReleased ? { notReleased } : {}) };
  }

  private grant(request: TeamSetupRequest): DirectApply | null {
    const lead = this.options.store.bot(request.botId);
    const targets = [...request.operations.flatMap((operation) => operation.action === "update" ? [operation.botId] : []), ...(request.deletion ? [request.deletion.botId] : [])];
    if (!targets.every((id) => setupChangeCovered(lead, this.options.store.bot(id)))) return null;
    return this.options.autoApply?.(request.botId, request.threadId) ?? null;
  }

  private cardData(request: TeamSetupRequest, immediate = false): OptionCardData {
    const permission = this.options.canPersist(request.botId, request.threadId);
    if (!permission.ok) throw new TeamSetupError(permission.error, permission.status);
    const lead = this.requester(request.botId);
    const lines = [`Why: ${request.reason}`];
    if (request.deletion) lines.push(`Delete @${request.deletion.name} (${request.deletion.botId}).`, `Permanently removes this bot, all its conversations, memory, instructions, skills, and any computer owned only by it. ${dataCleanupOn() ? "The Data tables only it could reach are deleted too. " : ""}Generated project files and shared team computers remain. Active work or an unavailable provider can block deletion safely.`);
    for (const operation of request.operations) {
      const current = this.options.store.bot(operation.botId);
      lines.push(`\n${operation.action === "create" ? "Create" : "Update"} @${operation.fields.name ?? current?.name} (${operation.action === "create" ? "new bot" : operation.botId})`);
      for (const [key, value] of Object.entries(operation.fields)) {
        if (key === "soul") {
          lines.push(...soulDiffLines(current?.soul ?? "", value as string));
        } else if (key === "modelSelection") {
          lines.push(`Default AI and model: ${current ? `${modelSelectionText(current.modelSelection)} → ` : ""}${modelSelectionText(value as ModelSelection)}`);
          if (current && typeof value === "object" && value !== null &&
              (value as ModelSelection).instanceId !== current.modelSelection.instanceId && this.options.driverCapabilities) {
            lines.push(...harnessCapabilityLines(
              this.options.driverCapabilities(current.modelSelection.instanceId),
              this.options.driverCapabilities((value as ModelSelection).instanceId),
            ));
          }
        } else if (key === "mcpServers") {
          const list = (names?: string[] | null) => names == null ? "every enabled server" : names.length ? names.join(", ") : "none";
          lines.push(`MCP servers it can use: ${current ? `${list(current.mcpServers)} → ` : ""}${list(value as string[])}`);
        } else {
          const before = current ? String(current[key as keyof BotRecord] ?? "") : undefined;
          lines.push(`${FIELD_LABELS[key] ?? key}: ${current ? `"${before}" → ` : ""}"${String(value)}"`);
        }
      }
    }
    if (request.group) {
      const { name, approvalMode, capabilityProfile } = request.group;
      lines.push(`\nGroup: ${JSON.stringify(name)}. Its people can chat with the new bot.`);
      if (approvalMode) lines.push(`Approval level, from the group: ${approvalMode}`);
      if (capabilityProfile) lines.push(`Capability profile, from the group: ${capabilityProfile}`);
    }
    if (!request.deletion) {
      lines.push("\nDefault models apply to groups, new threads and threads that never chose a model; a thread that chose one keeps it.");
      if (request.operations.some((operation) => operation.action === "create")) {
        lines.push(`New bots stay owner-owned after creation: ${(this.options.appsByGrant ?? appsComeByGrant)() ? "the apps granted to them or to everyone" : `the same connected apps as @${lead.name}`}, ${request.group?.approvalMode ? "the group's approval level" : "the workspace's default access level"}, a private workspace by default, avatar untouched.`);
      }
      lines.push(touchesMcp(request) ? "Other execution permissions are unchanged." : "Existing execution permissions are unchanged.");
    }
    if (!immediate) lines.push("After this decision the lead continues once with the result.");
    const title = request.deletion ? `Delete @${request.deletion.name}?`
      : `Apply setup for ${request.operations.length} ${request.operations.length === 1 ? "bot" : "bots"}?`;
    const detail = lines.join("\n");
    return {
      title, subtitle: detail, options: request.deletion ? ["Delete bot", "Cancel"] : ["Apply setup", "Cancel"], requestId: request.requestId,
      tool: request.deletion ? "delete_bot" : "set_up_team", teamSetupRequest: request,
    };
  }

  private card(request: TeamSetupRequest, from?: RequestFrom) {
    const card = this.cardData(request);
    const message = this.options.store.appendMessage(request.threadId, { role: "bot", kind: "options", ...(from ? { from } : {}), card });
    const { title, subtitle: detail } = card;
    return { requestId: request.requestId, messageId: message.id, title, summary: title, detail };
  }

  private applySetup(request: TeamSetupRequest, actor: HistoryActor, via: string, auth?: RequestAuth): TeamSetupResult {
    const before = request.operations.flatMap((operation) => {
      const bot = operation.action === "update" ? this.options.store.bot(operation.botId) : undefined;
      return bot ? [{ id: bot.id, profile: profileSnapshot(bot), servers: bot.mcpServers ? [...bot.mcpServers] : null }] : [];
    });
    // Written first, so a bot that was saved has them.
    for (const { action, botId, copyFromBotId } of request.operations) {
      if (action === "create") this.options.limitsBeside?.([request.botId, ...(copyFromBotId ? [copyFromBotId] : [])], botId);
    }
    // Security: what a new bot is connected to is decided now, by who is asking now. The stored request keeps what was asked.
    const missing = new Map<string, { lacks: NewBotMissing[]; model?: string }>();
    const decided = { ...request, operations: request.operations.map((operation) => {
      if (operation.action !== "create") return operation;
      const { connections: asked = [], model, ...fields } = operation.fields;
      const draft = { ...fields, id: operation.botId, createdBy: botOwner(this.requester(request.botId)) } as BotRecord;
      const answer = this.options.born?.(request.botId, request.threadId, asked, draft, model);
      if (answer?.missing.length) missing.set(operation.botId, { lacks: answer.missing, model });
      return { ...operation, fields: { ...fields, ...(answer?.connected.length ? { connections: answer.connected } : {}) } };
    }) };
    // Released when the card was made is not released now.
    const notReleased = [...this.leftOut.get(request) ?? []];
    if (via !== "revert") decided.operations = decided.operations.map((operation) => {
      const bot = operation.action === "update" ? this.options.store.bot(operation.botId) : undefined, names = operation.fields.mcpServers;
      if (!bot || !Array.isArray(names)) return operation;
      const mcpServers = this.releasedOf(bot, names);
      noteLeftOut(notReleased, bot.id, names, mcpServers);
      return { ...operation, fields: { ...operation.fields, mcpServers } };
    });
    const result = this.options.store.applyTeamSetup(decided, request.group?.approvalMode ?? this.options.newBotApproval?.());
    for (const bot of result.bots) {
      const found = missing.get(bot.id);
      if (!found) continue;
      bot.missing = found.lacks;
      this.options.missed?.(bot.id, found.lacks.map((one) => one.item), found.model);
    }
    if (request.group) for (const bot of result.bots) if (bot.action === "created") this.options.groupPlaced?.(request.group, bot);
    for (const { id, profile } of before) {
      const bot = this.options.store.bot(id);
      if (bot) recordProfileChange(id, actor, via, profile, profileSnapshot(bot));
    }
    if (via !== "revert" && notReleased.length) result.serversLeftOut = [...new Set(notReleased.map((one) => one.botId))];
    if (via !== "revert") try {
      this.options.reach?.recorded(request, auth, before.map(({ id, servers }) => ({ botId: id, before: servers, after: this.options.store.bot(id)?.mcpServers ?? null })));
    } catch (error) {
      // What was applied stays applied.
      console.error("a team setup left no line in the History:", error);
    }
    return result;
  }

  private async apply(request: TeamSetupRequest, immediate = false, canCommit?: () => boolean, auth?: RequestAuth): Promise<TeamSetupResult> {
    const receipt = this.options.store.bot(request.botId)?.lastTeamSetupReceipt;
    if (receipt?.requestId === request.requestId) return receipt.result;
    try {
      const revalidate = () => {
        // A still-Full conversation is not authority for an invocation that Stop or replacement revoked.
        if (immediate && canCommit && !canCommit()) throw new TeamSetupError("The requesting turn has expired; this setup was cancelled", 409);
        this.validate(request, true, immediate);
      };
      revalidate();
      if (!request.deletion) return this.applySetup(request, "bot", "team-setup", auth);
      await this.options.deleteBot(request.deletion.botId, revalidate, request);
      return { state: "applied", bots: [{ id: request.deletion.botId, name: request.deletion.name, action: "deleted" }], newTeams: [] };
    } catch (error) {
      const saved = this.options.store.bot(request.botId)?.lastTeamSetupReceipt;
      const detail = redactSecretsInText(error instanceof Error ? error.message : String(error));
      return saved?.requestId === request.requestId
        ? { ...saved.result, error: `The changes were saved, but cleanup needs attention: ${detail}` }
        : { state: error instanceof TeamSetupError ? "cancelled" : "failed", bots: [], newTeams: [], error: detail };
    }
  }

  private async applyImmediately(request: TeamSetupRequest, from?: RequestFrom, canCommit?: () => boolean) {
    const card = this.cardData(request, true);
    const before = request.deletion ? undefined : this.undoBefore(request);
    let result = await this.apply(request, true, canCommit);
    const undo = before && result.state === "applied" && !result.error ? this.undoRecord(result, before) : undefined;
    const title = result.state === "applied" ? (request.deletion ? `Deleted @${request.deletion.name}` : "Team setup applied") : "Team setup not applied";
    let messageId: string | undefined;
    try {
      messageId = this.options.store.appendMessage(request.threadId, { role: "bot", kind: "options", ...(from ? { from } : {}), card: {
        ...card, title, options: [], ...(result.state === "applied" ? { answered: "allow" as const, autoApplied: true } : { expired: true }), held: result.error,
        teamSetupRequest: { ...request, result, resumed: true, ...(undo ? { undo } : {}) },
      } }).id;
    } catch (error) {
      const detail = redactSecretsInText(error instanceof Error ? error.message : String(error));
      result = { ...result, error: [result.error, `The result could not be added to the conversation: ${detail}`].filter(Boolean).join(" ") };
    }
    return { requestId: request.requestId, messageId, title, summary: title, detail: card.subtitle, applied: result.state === "applied", state: result.state, result };
  }

  private undoBefore(request: TeamSetupRequest): TeamSetupUndo["before"] {
    const before: TeamSetupUndo["before"] = [];
    for (const operation of request.operations) {
      const bot = operation.action === "update" ? this.options.store.bot(operation.botId) : undefined;
      if (!bot) continue;
      const fields: Record<string, unknown> = {};
      for (const key of Object.keys(operation.fields) as Array<keyof TeamSetupFields>) {
        if (key !== "cwd" && key !== "connections" && key !== "model") fields[key] = structuredClone(bot[key]) ?? "";
      }
      before.push({ botId: bot.id, fields });
    }
    return before;
  }

  private undoRecord(result: TeamSetupResult, before: TeamSetupUndo["before"]): TeamSetupUndo {
    const created = result.bots.filter((bot) => bot.action === "created").map((bot) => bot.id);
    const revisions: Record<string, string> = {};
    for (const id of new Set([...created, ...before.map((entry) => entry.botId)])) {
      const bot = this.options.store.bot(id);
      if (bot) revisions[id] = teamSetupRevision(bot);
    }
    return { created, before, revisions };
  }

  /** Reverses a setup that applied on its own; changes nothing once a bot it touched changed since or a new bot was used. */
  async undo(args: { botId: string; threadId: string; requestId: string; auth?: RequestAuth }): Promise<{ claimed: false } | { claimed: true; state: "already_undone" | "undone" }
    | { claimed: true; state: "invalid"; error: string; status: number; stale?: true; errorKey?: string; errorParams?: unknown }> {
    const message = this.options.store.messagesFor(args.threadId).find((item) => item.card?.requestId === args.requestId && item.card.teamSetupRequest);
    const card = message?.card, request = card?.teamSetupRequest;
    if (!message || !card || !request) return { claimed: false };
    if (card.undone) return { claimed: true, state: "already_undone" };
    const cannot = (error: string, status = 409) => ({ claimed: true as const, state: "invalid" as const, error, status });
    if (!card.autoApplied || card.answered !== "allow" || !request.undo) return cannot("This change can't be undone here.");
    if (request.botId !== args.botId || request.threadId !== args.threadId) return cannot("This setup belongs to another conversation", 403);
    const { created, before, revisions } = request.undo;
    const changed = (ids: string[]) => ids.some((id) => {
      const bot = this.options.store.bot(id);
      return !bot || teamSetupRevision(bot) !== revisions[id] || (created.includes(id) &&
        ((bot.tasks?.length ?? 1) > 1 || this.options.store.messagesFor(bot.threadId).some((line) => line.role === "user")));
    });
    const ids = Object.keys(revisions);
    if (changed(ids)) return { ...cannot(UNDO_STALE), stale: true };
    if (ids.some((id) => this.options.targetBusy(id))) return cannot("Wait for the bots this setup changed to finish their work, then undo.");
    const refusal = created.map((id) => this.options.deletionRefusal(id)).find((reason) => reason !== null);
    if (refusal) return cannot(refusal);
    const restore = before.filter((entry) => Object.keys(entry.fields).length);
    const revert: TeamSetupRequest = { version: 1, requestId: newId(), botId: request.botId, threadId: request.threadId, reason: request.reason,
      createdAt: Date.now(), requesterRevision: request.requesterRevision, newTeams: [],
      operations: restore.map((entry) => ({ action: "update", botId: entry.botId, fields: entry.fields })) };
    // Giving back what was narrowed widens, whoever narrowed it. "Every server" was kept as "".
    const past = this.options.reach?.answered(args.auth ?? { kind: "turn" }, { ...revert, operations: revert.operations.map((operation) =>
      "mcpServers" in operation.fields && !Array.isArray(operation.fields.mcpServers) ? { ...operation, fields: { ...operation.fields, mcpServers: undefined } } : operation) });
    if (past) {
      const { message: error, status, errorKey, errorParams } = closedTo(past);
      return { claimed: true, state: "invalid", error, status, errorKey, errorParams };
    }
    try {
      for (const id of created) await this.options.deleteBot(id, () => { if (changed([id])) throw new TeamSetupError(UNDO_STALE, 409); });
      if (restore.length) this.applySetup(revert, "user", "revert");
    } catch (error) {
      return cannot(redactSecretsInText(error instanceof Error ? error.message : String(error)).slice(0, 500));
    }
    this.options.store.patchMessage(args.threadId, message.id, { card: { ...card, undone: true } });
    return { claimed: true, state: "undone" };
  }

  async resolve(args: { botId: string; threadId: string; requestId: string; behavior: string; auth?: RequestAuth }) {
    const message = this.options.store.messagesFor(args.threadId).find((item) => item.card?.requestId === args.requestId && item.card.teamSetupRequest);
    const card = message?.card, request = card?.teamSetupRequest;
    if (!message || !card || !request) return null;
    if (request.botId !== args.botId || request.threadId !== args.threadId || request.requestId !== args.requestId) throw new TeamSetupError("This setup belongs to another conversation", 403);
    if (args.behavior !== "allow" && args.behavior !== "deny") throw new TeamSetupError("Confirm or cancel this setup", 400);
    // A card closed by Stop/dismiss must never resurrect its review or wake the stopped conversation.
    if (card.answered || card.dismissed || card.expired) {
      const result = request.result ?? { state: "cancelled" as const, bots: [], newTeams: [], error: "This setup card was closed" };
      return { result, request: { ...request, result }, messageId: message.id, duplicate: true };
    }
    // Before anything is marked, so the card stays for who may.
    const past = args.behavior === "allow" ? this.options.reach?.answered(args.auth ?? { kind: "turn" }, request) : null;
    if (past) throw closedTo(past);
    if (this.resolving.has(request.requestId)) throw new TeamSetupError("This setup is already being applied", 409);
    this.resolving.add(request.requestId);
    try {
      const receipt = this.options.store.bot(request.botId)?.lastTeamSetupReceipt;
      let result: TeamSetupResult;
      if (receipt?.requestId === request.requestId) result = receipt.result;
      else if (args.behavior === "deny") result = { state: "denied", bots: [], newTeams: [] };
      else result = await this.apply(request, false, undefined, args.auth);
      const dead = result.state !== "applied" && result.state !== "denied";
      this.options.store.patchMessage(args.threadId, message.id, { card: { ...card, ...(dead ? { expired: true, options: [] } : { answered: result.state === "applied" ? "allow" : "deny" }), held: result.error, teamSetupRequest: { ...request, result } } });
      return { result, request: { ...request, result }, messageId: message.id, duplicate: false };
    } finally { this.resolving.delete(request.requestId); }
  }
}
