import { editorOf } from "../host/automation-authority.ts";

import type { BotCreateResponse, WireBot } from "../../shared/wire.ts";
import { copiedRecord } from "../bot-copy.ts";
import { freshLook, NEW_BOT_FINISH } from "../bot-look.ts";
import { validateBotCwd } from "../bot-cwd.ts";
import { parseBotProfilePatch } from "../bot-profile.ts";
import { accessFromVisibility, visibilityFromAccess } from "../../shared/bot-access.ts";
import { parseVisibility } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import { serverEntries } from "./bot-access.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { MAX_MCP_SERVERS_TOTAL, mcpServerNameError } from "../mcp-registry.ts";
import { journalMemoryWrite } from "../memory-journal.ts";
import { mergeBotCreationDefaults } from "../bot-creation-defaults.ts";
import { resolveBotCreationDefaults } from "../new-bot-defaults.ts";
import { botModel, modelResources, resourcesLacked } from "../bot-models.ts";
import { NEW_BOT_MODEL } from "../../shared/bot-models.ts";
import { floorOf } from "../manager-limits.ts";
import { isConnectionId, type ConnectionId } from "../../shared/connections.ts";
import { respondsForBot, respondsForUnit } from "../bot-responsibility.ts";
import type { ConnectionRequests } from "../connection-requests.ts";
import { connectAllowed } from "../host/may-connect.ts";
import { ASKED_CLOSED, neverWiderThan, onlyNarrows } from "../never-wider.ts";
import { newBotAnswer, newBotStart, type NewBotCompany } from "../new-bot-start.ts";
import { PRESET_UNAVAILABLE_MESSAGE, applyPresetToBot, presetOffered, type OrgInstallStatus, type PresetStore } from "../presets.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { UnitDefaults } from "../../shared/org.ts";
import { may, memberBotCreateViolation, type RequestAuth } from "../request-auth.ts";
import { permissionRefusal, trustRefusal } from "../identity/trust-fields.ts";
import type { RoutineManager } from "../routines.ts";
import { librarySkillOptOuts, setLibrarySkillOptOut } from "../skill-library.ts";
import { installOrgSkill, installSkill, parseSkillMd, setSkillEnabled } from "../skills.ts";
import type { BotRecord, Store } from "../store.ts";
import { writeMemoryFile, writeMemoryTopic } from "../workspace.ts";
import { refusalBody, refusalText, userError } from "../user-errors.ts";
import type { ServerErrorBody } from "../../shared/server-text.ts";
import { PASS, type RouteHandler } from "./table.ts";

export type ModelSelectionCheck = { ok: true; selection: ModelSelection } | ({ ok: false; status: number } & ServerErrorBody);

export interface BotCreateRouteDeps {
  store: Store;
  cfg: AppConfig;
  presetStore: Pick<PresetStore, "resolve">;
  orgInstallStatuses(): ReadonlyMap<string, OrgInstallStatus>;
  maxWorkspaceBots: number;
  routines(): RoutineManager | null;
  storedAvatarExists(avatarUrl: string): boolean;
  defaultSelection(): Promise<ModelSelection>;
  engineOf(instanceId: string): string | undefined;
  checkedModelSelection(raw: unknown, current?: { selection: ModelSelection; busy: boolean }, requireAvailableModel?: boolean): ModelSelectionCheck;
  wireBot(bot: BotRecord): WireBot;
  /** Whoever makes a bot is its owner, by their key. */
  serverPeople: Pick<PeopleDirectory, "isActive">;
  /** Starts writing personal answers for a new bot's setup card; never awaited. */
  personaliseSetupCard?(bot: BotRecord): void;
  /** Whether whoever asks sees this bot at all. */
  sees(auth: RequestAuth, botId: string): boolean;
  /** Gives the second bot the first one's own usage cap, when it has one. */
  copyUsageCap(from: string, to: string): void;
  /** Making a bot straight into a group. */
  units?: NewBotUnit;
  /** Where what a new bot was to have, and whoever made it may not connect, is kept as missing. */
  connectionRequests: Pick<ConnectionRequests, "open">;
  /** Whether the person's own connected apps serve this bot. */
  ownAppsServe(person: string, botId: string): boolean;
  /** What the company connected, for telling what a new bot would reach. */
  company(): NewBotCompany;
}

export interface NewBotUnit {
  /** Why this caller may not put a new bot in the group; null when they may. */
  refusal(auth: RequestAuth, unitId: string): { status: number; body: object } | null;
  startsWith(unitId: string): UnitDefaults;
  /** The bot was made in the group: the structure and the trail learn it. */
  placed(auth: RequestAuth, bot: { id: string; name: string }, unitId: string): void;
}

const OWN_ID = /^[\w-]{8,128}$/;

/** A bot sent from the person's other computer keeps its id and its conversation's, so later sends and Bring newer
 * chats find it. Only ids in the server's own form, and only while nothing here uses them, compared as the roster compares
 * them: exact case, and case-insensitively too. A bot whose id differs from one here only by case could otherwise be
 * brought in beside it, and every id a teammate writes would then be ambiguous between the two. */
export function keptBotIds(body: Record<string, unknown>, store: Pick<Store, "bot" | "botByThread" | "groupByThread"> & { bots: ReadonlyArray<Pick<BotRecord, "id">> }): { id?: string; threadId?: string } | { error: string } {
  const { id, threadId } = body;
  if (id === undefined && threadId === undefined) return {};
  if (typeof id !== "string" || !OWN_ID.test(id) || (threadId !== undefined && (typeof threadId !== "string" || !OWN_ID.test(threadId)))) {
    return { error: "id and threadId must be ids of letters, digits, - and _ (8 to 128)" };
  }
  if (store.bot(id) || store.botByThread(id) || store.groupByThread(id)) return { error: "a bot with this id already exists here" };
  const folded = id.toLowerCase();
  if (store.bots.some(bot => bot.id.toLowerCase() === folded)) return { error: "a bot with this id already exists here" };
  if (threadId !== undefined && (threadId === id || store.bot(threadId) || store.botByThread(threadId) || store.groupByThread(threadId))) {
    return { error: "this conversation id is already used here" };
  }
  return { id, ...(threadId === undefined ? {} : { threadId }) };
}

/** The fields a request to make a bot asks for itself. The New bot defaults it may take are the host owner's choice. */
export function createBotCreateRoutes(deps: BotCreateRouteDeps): RouteHandler {
  const {
    store, cfg, presetStore, orgInstallStatuses,
    maxWorkspaceBots: MAX_WORKSPACE_BOTS,
    storedAvatarExists, defaultSelection, checkedModelSelection, wireBot,
  } = deps;
  const answered = (bot: BotRecord) => ({
    ...wireBot(bot),
    messages: store.messagesFor(bot.threadId),
    activeLeafId: store.activeLeaf(bot.threadId),
  });

  /** POST /api/bots { copyOf, name? }: a copy of a bot, made whole by the server (bot-copy.ts). */
  function copyBot(auth: RequestAuth, body: Record<string, unknown>): { status: number; body: object } {
    if (!may(auth, "bots.manage")) return { status: 403, body: permissionRefusal("bots.manage") };
    const other = Object.keys(body).find((key) => key !== "copyOf" && key !== "name");
    if (other) return { status: 400, body: userError("serverError.bot.copyOnlyName", { field: other }) };
    const source = typeof body.copyOf === "string" && deps.sees(auth, body.copyOf) ? store.bot(body.copyOf) : null;
    if (!source) return { status: 404, body: userError("serverError.bot.missing") };
    const named = parseBotProfilePatch({ name: body.name === undefined ? `${source.name.slice(0, 95)} copy` : body.name as string }, true);
    if (!named.ok) return { status: 400, body: refusalText(named.error) };
    if (store.bots.length >= MAX_WORKSPACE_BOTS) return { status: 409, body: userError("serverError.bot.limit", { max: MAX_WORKSPACE_BOTS }) };
    const person = auth.kind === "session" ? personKey(auth.session) : null;
    const { record, closed } = copiedRecord(source, {
      person, may: (permission) => may(auth, permission), active: (key) => deps.serverPeople.isActive(key),
      browserProfile: (id) => (cfg.browserProfiles ?? []).some((profile) => profile.id === id),
    });
    const look = freshLook(store.bots);
    const bot = store.createBot({
      ...named.patch, title: source.title, description: source.description, soul: source.soul, modelSelection: structuredClone(source.modelSelection),
      color: look?.color, mascotBody: look?.mascotBody, mascotMaterial: NEW_BOT_FINISH,
      ...(person ? { createdBy: person } : {}), visibility: record.visibility,
    }, { settle: (made) => {
      // These two are kept outside the record: written first, so a copy that was saved has them.
      for (const skill of librarySkillOptOuts(source.id)) setLibrarySkillOptOut(made.id, skill, true);
      deps.copyUsageCap(source.id, made.id);
      store.patchBot(made.id, record);
    } });
    deps.personaliseSetupCard?.(bot);
    return { status: 201, body: { bot: answered(bot), ...(closed.length ? { closed } : {}) } satisfies BotCreateResponse<ReturnType<typeof store.messagesFor>[number]> };
  }

  return async ({ req, res, path, method, auth, json, readBody, url }) => {
    const routines = deps.routines();
    if (method === "GET" && path === "/api/new-bot") {
      const unitId = url.searchParams.get("unitId") ?? undefined;
      const refused = unitId === undefined ? null : deps.units?.refusal(auth, unitId) ?? null;
      if (refused) return json(res, refused.status, refused.body);
      const group = unitId === undefined ? undefined : deps.units?.startsWith(unitId);
      // The default's own AI goes only to who may take the defaults whole.
      const named = may(auth, "bots.manage") ? mergeBotCreationDefaults(cfg.newBotDefaults, group)?.profile.modelSelection : undefined;
      const engine = deps.engineOf((named?.instanceId ? named : await defaultSelection()).instanceId);
      const start = newBotStart(auth, cfg.newBotDefaults, group), asked = url.searchParams.get("model"), model = asked === null ? undefined : botModel(cfg, asked);
      if (asked !== null && (!model || model.kind === "personal")) return json(res, 400, userError("serverError.bot.noModel"));
      const person = auth.kind === "session" ? personKey(auth.session) : null;
      // The bot as the creation would hold it, before it has a name or an id.
      const draft = { id: "", ...(person ? { createdBy: person } : {}), ...(unitId ? { unitId } : {}), ...(may(auth, "bots.manage") ? {} : { managerLimits: floorOf({ ...start.limits, ...(group?.capabilityProfile ? { capabilityProfile: group.capabilityProfile } : {}) }) }) } as BotRecord;
      const who = { person, holds: (permission: Permission) => may(auth, permission), edits: person !== null, responds: unitId !== undefined && respondsForUnit(person ?? undefined, unitId) };
      return json(res, 200, await newBotAnswer(auth, start, group, unitId, deps.company(), store.profileOff ?? (() => []), engine, model && { model, who, draft }));
    }
    if (method === "POST" && path === "/api/bots") {
      let body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json(res, 400, { error: "bot must be a JSON object" });
      }
      if (body.copyOf !== undefined) {
        const copy = copyBot(auth, body);
        return json(res, copy.status, copy.body);
      }
      {
        // Off is no computer: nobody needs trust to ask for less.
        const { computer: _off, ...others } = Object(body.settings) as Record<string, unknown>;
        const trusted = trustRefusal(auth, _off === "off" ? { ...body, settings: others } : body);
        if (trusted) return json(res, 403, { ...permissionRefusal("bots.trust"), error: `forbidden: "${trusted}" takes the bots.trust permission` });
      }
      const { connections: own, model: named, ...unlisted } = body as Record<string, unknown>;
      body = unlisted;
      let missing: NonNullable<BotCreateResponse["missing"]> = [];
      const heldToDefaults = !may(auth, "bots.manage");
      if (heldToDefaults) {
        if (!may(auth, "bots.create")) return json(res, 403, userError("serverError.auth.lacksScope", { scope: "admin" }));
        const field = memberBotCreateViolation(body, auth.kind === "session" && Boolean(auth.principal), ASKED_CLOSED);
        if (field) return json(res, 403, { error: `forbidden: "${field}" is an admin's to set` });
        // The saved New bot defaults are an admin's choices, some of them an admin's alone to make: they give this bot
        // nothing, and hold it to what they take away (`limits`).
        body = { ...body, useDefaults: false };
      }
      // With neither a model nor a list, New bot's, unless the request asks for none of the defaults.
      const modelId = named ?? (own === undefined && unlisted.useDefaults !== false ? NEW_BOT_MODEL : undefined);
      const model = typeof modelId === "string" ? botModel(cfg, modelId) : undefined;
      if (modelId !== undefined && (!model || model.kind === "personal")) return json(res, 400, userError("serverError.bot.noModel"));
      const listed = own ?? model?.connections ?? [];
      if (!Array.isArray(listed) || !listed.every(isConnectionId) || new Set(listed).size !== listed.length) return json(res, 400, userError("serverError.bot.badConnections"));
      const wanted: ConnectionId[] = listed;
      const kept = keptBotIds(body, store);
      if ("error" in kept) return json(res, kept.error.includes("already") ? 409 : 400, { error: kept.error });
      const { id: _id, threadId: _threadId, ...rest } = body;
      body = rest;
      const { unitId, ...unplaced } = body;
      body = unplaced;
      if (unitId !== undefined) {
        if (typeof unitId !== "string" || !deps.units) return json(res, 400, { error: "unitId must name a group" });
        const refused = deps.units.refusal(auth, unitId);
        if (refused) return json(res, refused.status, refused.body);
      }
      const group = typeof unitId === "string" ? deps.units!.startsWith(unitId) : undefined;
      const effectiveDefaults = mergeBotCreationDefaults(cfg.newBotDefaults, group);
      const template = resolveBotCreationDefaults(effectiveDefaults, body);
      const settings = template.profile;
      const { held: limits, closedOnly } = newBotStart(auth, cfg.newBotDefaults, group);
      if (limits) {
        const asked = Object(body.settings) as Record<string, unknown>, less = onlyNarrows(asked, limits);
        const more = closedOnly.find((field) => asked[field] !== undefined && asked[field] !== null && !less.has(field));
        if (more) return json(res, 403, userError("serverError.bot.moreThanDefault", { field: more }));
      }
      if (body.preset !== undefined && (typeof body.preset !== "string" || !/^[\w-]{1,64}$/.test(body.preset))) {
        return json(res, 400, { error: "preset must be a preset id from New bot" });
      }
      const resolvedPreset = typeof body.preset === "string" ? presetStore.resolve(body.preset) : null;
      const preset = resolvedPreset && presetOffered(resolvedPreset.row, orgInstallStatuses()) ? resolvedPreset : null;
      if (body.preset !== undefined && !preset) return json(res, 404, { error: PRESET_UNAVAILABLE_MESSAGE });
      body = { ...body, ...settings, name: settings.name };
      // Custom is never set at creation.
      if (settings.approvalMode === "custom") {
        return json(res, 403, { error: "Custom approval can't be set when creating a bot. Choose another level." });
      }
      if (settings.avatarUrl && !storedAvatarExists(settings.avatarUrl)) {
        return json(res, 400, { error: "avatarUrl must reference an existing stored image" });
      }
      if (settings.browserProfile && settings.browserProfile !== "guest" && !(cfg.browserProfiles ?? []).some(profile => profile.id === settings.browserProfile)) {
        return json(res, 400, { error: "browserProfile must name an existing browser profile" });
      }
      if (settings.mcpServers?.some(name => mcpServerNameError(name) !== null) || (settings.mcpServers?.length ?? 0) > MAX_MCP_SERVERS_TOTAL) {
        return json(res, 400, { error: "Invalid MCP server selection" });
      }
      const checkedCwd = validateBotCwd(settings.cwd ?? null);
      if (!checkedCwd.ok) return json(res, 400, refusalBody(checkedCwd));
      if (body.requireAvailableModel !== undefined && typeof body.requireAvailableModel !== "boolean") {
        return json(res, 400, { error: "requireAvailableModel must be true or false" });
      }
      if (body.requireAvailableModel === true && body.modelSelection === undefined) {
        return json(res, 400, { error: "requireAvailableModel requires modelSelection" });
      }
      const profileInput = Object.fromEntries(
        ["name", "title", "description"]
          .filter((key) => body[key] !== undefined)
          .map((key) => [key, body[key]]),
      );
      const profile = parseBotProfilePatch(profileInput, true);
      if (!profile.ok) return json(res, 400, refusalText(profile.error));
      const creator = auth.kind === "session" ? personKey(auth.session) : undefined;
      if (body.reportsTo !== undefined && body.reportsTo !== null) return json(res, 400, userError("serverError.owner.teamOnly"));
      let selection: ModelSelection;
      if (body.modelSelection === undefined) {
        selection = await defaultSelection();
      } else {
        const checked = checkedModelSelection(body.modelSelection, undefined, body.requireAvailableModel === true);
        if (!checked.ok) return json(res, checked.status, refusalBody(checked));
        selection = checked.selection;
      }
      // The capacity check sits beside the synchronous write, after every await.
      if (store.bots.length >= MAX_WORKSPACE_BOTS) {
        return json(res, 409, userError("serverError.bot.limit", { max: MAX_WORKSPACE_BOTS }));
      }
      // Apply the audience before creation can announce the bot to members.
      const created = body.visibility === undefined ? null : parseVisibility(body.visibility, serverEntries(null, deps.serverPeople));
      if (created && !created.ok) return json(res, 400, { error: created.error });
      // Nobody reads every bot, so a list that leaves out whoever makes the bot would hide it from them.
      const audience = created?.ok ? visibilityFromAccess(accessFromVisibility(created.visibility), creator ?? null) : undefined;
      // Checked again beside the synchronous write: an await above let another request take the same id.
      if (kept.id && "error" in keptBotIds(kept, store)) return json(res, 409, { error: "a bot with this id already exists here" });
      // A bot moved in from another computer keeps its own look; a new one named no look starts in a fresh one, and one named no finish starts Matte.
      const look = kept.id || settings.color || settings.mascotBody ? undefined : freshLook(store.bots);
      const bot = store.createBot({ ...profile.patch, soul: settings.soul, modelSelection: selection,
        avatarId: settings.avatarId, toolScope: settings.toolScope ?? undefined, color: settings.color ?? look?.color, mascotBody: settings.mascotBody ?? look?.mascotBody,
        mascotMaterial: kept.id || settings.mascotMaterial !== undefined ? undefined : NEW_BOT_FINISH,
        ...(creator ? { createdBy: creator } : {}),
        ...(audience ? { visibility: audience } : {}) }, { ...(kept.id ? { ...kept, seedMessages: false } : {}), settle: (made) => {
        const { toolScope: _toolScope, ...ordinary } = settings;
        store.patchBot(made.id, {
          // Store creation completed the workspace defaults (effort included): the rest of the template must not undo them.
          ...ordinary, name: made.name, modelSelection: made.modelSelection,
          mascotExpression: ordinary.mascotExpression ?? undefined,
          avatarUrl: ordinary.avatarUrl || undefined,
          computer: ordinary.computer ?? undefined, cwd: checkedCwd.cwd ?? undefined,
          mcpServers: ordinary.mcpServers ?? undefined, connectorTools: ordinary.connectorTools ?? undefined, connectorScopes: ordinary.connectorScopes ?? undefined,
          browserProfile: ordinary.browserProfile || undefined,
          voiceNoteEveryReply: ordinary.voiceNoteEveryReply ?? undefined,
          autoApprove: ordinary.approvalMode === "auto",
          // Only takes away, so it holds whether or not the saved defaults were asked for.
          ...(group?.capabilityProfile ? { capabilityProfile: group.capabilityProfile } : {}),
          ...(typeof unitId === "string" ? { unitId } : {}),
        } as Partial<BotRecord>);
        if (limits) store.patchBot(made.id, {
          ...neverWiderThan(store.bot(made.id) ?? made, limits, store.profileOff),
          ...(heldToDefaults ? { managerLimits: floorOf({ ...limits, ...(group?.capabilityProfile ? { capabilityProfile: group.capabilityProfile } : {}) }) } : {}),
        });
        const resources = model ? modelResources(model) : [];
        if (!wanted.length && !resources.length) return;
        // Security: with its limits and its floor already on it, and before anyone sees it.
        const who = { person: creator ?? null, holds: (permission: Permission) => may(auth, permission), edits: creator !== undefined, responds: respondsForBot(creator, made.id) };
        const allowed = connectAllowed(who, store.bot(made.id) ?? made, wanted, store.profileOff ?? (() => []));
        const { grants, personApps } = deps.company().resources;
        missing = [...allowed.missing, ...resourcesLacked(resources, made.id, creator, { granted: (id, item) => grants.granted(id, item), personApps, ownAppsServe: deps.ownAppsServe })];
        if (allowed.connected.length) store.patchBot(made.id, { connections: allowed.connected });
        if (missing.length) deps.connectionRequests.open(made.id, missing.map(({ item }) => item), "model", model?.id);
      } });
      const createdRoutines: Array<{ id: string; name: string; enabled: boolean }> = [];
      try {
        const presetSkills = new Set(preset?.preset.skills ?? []);
        const presetNotes = new Set(Object.keys(preset?.preset.seed?.memory ?? {}));
        for (const [file, text] of Object.entries(template.memory)) {
          if (presetNotes.has(file)) continue;
          journalMemoryWrite(bot.id, file, text, { actor: "person", via: "api" });
        }
        if (preset) {
          applyPresetToBot(bot.id, preset, {
            store,
            skills: { install: installSkill, setEnabled: setSkillEnabled, installOrg: installOrgSkill },
            memory: { writeIndex: writeMemoryFile, writeTopic: writeMemoryTopic },
          });
        }
        for (const skill of template.skills) {
          if (presetSkills.has(skill.name)) continue;
          const parsed = parseSkillMd(skill.text);
          if ("error" in parsed || parsed.name !== skill.name) throw Object.assign(new Error("Skill name does not match its contents"), { status: 400 });
          const installed = installSkill(bot.id, skill.source, [{ path: "SKILL.md", content: skill.text }]);
          if ("error" in installed) throw Object.assign(new Error(installed.error), { status: 422 });
          if (skill.enabled) {
            const enabled = setSkillEnabled(bot.id, skill.name, true);
            if ("error" in enabled) throw Object.assign(new Error(enabled.error), { status: 422 });
          }
        }
        for (const routine of template.routines) {
          const created = routines!.create({ ...routine, botId: bot.id, enabled: false }, undefined, editorOf(auth));
          createdRoutines.push({ id: created.id, name: routine.name, enabled: routine.enabled !== false });
        }
      } catch (error) {
        for (const routine of createdRoutines) routines!.remove(routine.id);
        store.deleteBot(bot.id);
        throw error;
      }
      // Creation is complete: activation errors must not invite a duplicate retry or delete a bot whose routine may have run.
      const warnings: string[] = [];
      // Nothing is turned on before someone chooses its mandate (ADR 0021): the screen asks and turns each one on.
      const routinesToTurnOn = createdRoutines.filter((routine) => routine.enabled).map(({ id, name }) => ({ id, name }));
      if (typeof unitId === "string") deps.units!.placed(auth, bot, unitId);
      deps.personaliseSetupCard?.(bot);
      return json(res, 201, {
        ...(warnings.length ? { warnings } : {}),
        ...(routinesToTurnOn.length ? { routinesToTurnOn } : {}),
        ...(missing.length ? { missing } : {}),
        bot: answered(bot),
      } satisfies BotCreateResponse<ReturnType<typeof store.messagesFor>[number]>);
    }
    return PASS;
  };
}
