// The groups, wired into the server (ADR 0014): the screen's routes, a bot's group, the bot's two tools, the answer and
// Undo of their cards, what the groups give each person, and the notice for a group left with no responsible.

import { personKeyOf } from "../person-key.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { takeImportName } from "../../shared/import-name.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { teamPowers, readPersonOrgWith } from "../team-powers.ts";
import { holdsTeamTools } from "../unit-lead.ts";
import { appendAdminAction } from "../admin-activity.ts";
import { appendDecision } from "../decision-log.ts";
import type { createManages } from "../identity/manages.ts";
import { ORG_LIMITS, OrgError, type Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { createOrgSetupRequests, type OrgBots, type OrgSetupRequestsDeps } from "../org-setup-requests.ts";
import { personKey } from "../person-key.ts";
import { teamBackupStructure } from "../team-backup-structure.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { permissionRefusal } from "../identity/trust-fields.ts";
import type { NewBotUnit } from "../routes/bots-create.ts";
import { createBotUnitRoutes, mayMoveBot } from "../routes/bot-unit.ts";
import { createInternalOrgRoutes, type InternalOrgDeps, NO_PERSON, orgCatalog, type OrgTurn } from "../routes/internal-org.ts";
import type { TeamSetupGroup } from "../../shared/team-setup.ts";
import { createOrgRoutes } from "../routes/org.ts";
import { PASS, type RouteContext } from "../routes/pass.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import { configureUnitAccess, unitReaders } from "../unit-access.ts";
import { createUnitRooms } from "../unit-rooms.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import type { UnitWork } from "../identity/unit-work.ts";
import { unitLine } from "../unit-grants.ts";
import { createUnitReach, readUnitReachWith } from "../unit-reach.ts";
import { createUnitWall } from "../unit-wall.ts";
import { setUnitWall } from "../peer-roster.ts";
import { configureUnitContext, createUnitContexts } from "../unit-context.ts";
import { createUnitDefaults } from "../unit-defaults.ts";
import type { AutomationLog } from "./automation-log.ts";
import type { AgentDenials } from "./agent-denials.ts";
import { readBotResponsibilityWith, respondsForBot } from "../bot-responsibility.ts";
import { askerOf } from "./event-channel-view.ts";
import { createUnconnected } from "../studio/unconnected.ts";
import { createOrgHost } from "./org-host.ts";
import type { Changes } from "../studio/changes.ts";
import { createStructureWrites } from "../studio/structure-writes.ts";
import { studioChanged } from "../studio/live.ts";
import { serveGroupAsks } from "../studio/asks.ts";

export interface OrgSetupHostDeps {
  dataDir: string;
  identity: {
    org: Org;
    manages: ReturnType<typeof createManages>;
    people: PeopleDirectory;
    onPersonChanged(listener: (personIds: string[]) => void): () => void;
    resourceGrants: ResourceGrants;
    unitWork: UnitWork;
    studio: { changes: Changes };
  };
  store(): Pick<Store, "bot" | "bots" | "groups" | "createGroup" | "patchGroup" | "patchBot" | "groupByThread" | "messagesFor" | "appendMessage" | "patchMessage">;
  log: AutomationLog;
  coordinatorChanged?(unitId: string, former: string | null, next: string | null): void;
  denials: Pick<AgentDenials, "deny">;
  unattended(threadId: string, generation: string): boolean;
  /** Whether the conversation holds content from outside (host/turn-taint.ts). */
  readOutside?(threadId: string): boolean;
  inbox(): { deliver(to: string, delivery: { kind: "message"; from: { name: string }; text: string; title: string; notify: "incident" }): unknown };
  language(person: string): string | undefined;
  /** Refuses moving a bot to a group while that would change the computer of work under way. */
  assertIdle(before: BotRecord, after: BotRecord): void;
  /** Who reads which bot changed: views are forgotten and members' streams start again. */
  accessChanged(): void;
  /** `features.singleLine`, as it was at the start. */
  singleLine?: boolean;
  announce(frame: { kind: "org"; version: number; unitId?: string }): void;
}

/** What the internal block of one call hands in. */
export interface OrgCall {
  capability: { botId: string; threadId: string; generation: string; actor?: string };
  /** Throws once the turn that asks is over. */
  requireActive(): void;
  /** The internal block's shared body reader. */
  readBody(): Promise<unknown>;
  closed?: InternalOrgDeps["closed"];
  /** Whether the conversation is still this bot's. */
  owns(botId: string, threadId: string): boolean;
}

export function createOrgSetupHost(deps: OrgSetupHostDeps) {
  /** Tells the open screens to read the groups again (src/lib/org-events.ts). */
  const announce = (unitId?: string) => {
    deps.announce({ kind: "org", version: deps.identity.org.read().version, ...(unitId ? { unitId } : {}) });
    studioChanged();
  };
  /** Where a plan being run would put bots (org-setup-requests.ts), for whoever counts a group's bots meanwhile. */
  const staged = new Map<string, string | null>();
  const place = (botId: string, at: { unitId: string | null; subgroups: boolean }) =>
    deps.store().patchBot(botId, { unitId: at.unitId ?? undefined, unitSubgroups: at.subgroups || undefined });
  const guardMove = (botId: string, unitId: string | null) => {
    const bot = deps.store().bot(botId);
    if (bot) deps.assertIdle(bot, { ...bot, unitId: unitId ?? undefined });
  };
  const holdsEveryBot = (person: string) => deps.identity.people.permissionsOf(person)?.has("bots.manage") === true;
  const contexts = createUnitContexts();
  const defaults = createUnitDefaults();
  const work = deps.singleLine ? deps.identity.unitWork : undefined;
  work?.readBotsWith((id) => {
    const bot = deps.store().bot(id);
    return bot ? { name: bot.name, unitId: staged.has(id) ? staged.get(id) ?? undefined : bot.unitId, personal: Boolean(bot.defaultBot) } : undefined;
  });
  configureUnitContext({ contexts, units: () => deps.identity.org.read().units, ...(work ? { workLine: work.workLine } : {}) });
  const reach = createUnitReach();
  const rooms = createUnitRooms({ store: deps.store, units: () => deps.identity.org.read().units });
  /** The rooms follow their groups before anyone's view is built again. */
  const accessChanged = () => {
    rooms.sync();
    deps.accessChanged();
  };
  setUnitWall(createUnitWall({ reach: () => reach.read(), units: () => deps.identity.org.read().units, coordinators: () => deps.identity.org.read().coordinators }));
  // The company's releases to groups (2026-12-13-12 F8): who is in which group is read here, live.
  const grants = deps.identity.resourceGrants;
  const lineOf = (unitId: string | null | undefined) => unitLine(deps.identity.org.read().units, unitId);
  grants.readGroupsWith({
    botIds: () => deps.store().bots.map((bot) => bot.id),
    lineOf: (botId) => lineOf(deps.store().bot(botId)?.unitId),
    nameOf: (unitId) => deps.identity.org.read().units.get(unitId)?.name,
  });
  grants.subscribe((changes) => {
    if (changes.some((change) => change.target.startsWith("group:"))) announce();
  });
  /** After the structure or a bot's group changed: an archived group releases nothing, and who got or lost is told. */
  const settleReleases = () => {
    try {
      for (const unitId of grants.groups()) if (!lineOf(unitId).length) grants.forgetGroup(unitId, "system");
      grants.settle();
    } catch (error) {
      console.error("the releases to groups could not follow the change:", error);
    }
  };
  /** What entering `to` brings a bot, by the names the card, the dialog and the Audit log say. */
  const gains = (botId: string, from: string | null, to: string) =>
    grants.gains(botId, lineOf(from), lineOf(to)).map((resource) => resource.slice(resource.indexOf(":") + 1));
  const gainsUnder = (unitId: string, parentId: string, bots: readonly BotRecord[] = deps.store().bots) => [...new Set(bots.flatMap((bot) => {
    const line = lineOf(staged.has(bot.id) ? staged.get(bot.id) : bot.unitId), at = line.indexOf(unitId);
    return at < 0 ? [] : grants.gains(bot.id, line, [...line.slice(0, at + 1), ...lineOf(parentId)]);
  }))].map((resource) => resource.slice(resource.indexOf(":") + 1));
  const unconnected = createUnconnected({ manages: (person, unitId) => deps.identity.manages.managesUnit(person, unitId), sees: (person, botId) => studio?.viewer(person)?.visible.bot(botId) === true, asks: (botId) => studio?.asks(botId) === true });
  const host = createOrgHost({
    gains,
    gainsUnder,
    contexts,
    defaults,
    ...(work ? { work } : {}),
    contextWritten: announce,
    coordinatorChanged: deps.coordinatorChanged,
    org: deps.identity.org,
    manages: deps.identity.manages,
    people: deps.identity.people,
    reach,
    botUnit: (botId) => (staged.has(botId) ? staged.get(botId) ?? undefined : deps.store().bot(botId)?.unitId),
    roomFor: (person, unitId) => unitReaders(unitId).includes(person) && deps.identity.people.permissionsOf(person)?.has("rooms.create") === true && deps.store().bots.some((bot) => bot.unitId === unitId && !bot.hidden && !bot.defaultBot),
    botsIn: (unitId) => deps.store().bots.filter((bot) => (staged.has(bot.id) ? staged.get(bot.id) : bot.unitId) === unitId).length,
    movable: (person) => {
      const every = holdsEveryBot(person);
      return deps.store().bots.filter((bot) => !bot.defaultBot && (every || (bot.unitId && deps.identity.manages.managesUnit(person, bot.unitId))))
        .map((bot) => ({ id: bot.id, name: bot.name, unitId: bot.unitId ?? null, ...(bot.unitSubgroups ? { subgroups: true as const } : {}), ...(unconnected(person, bot.id, bot.unitId) ? { unconnected: true as const } : {}) }));
    },
    log: deps.log,
    tell: (person, { name }) => {
      const language = deps.language(person);
      deps.inbox().deliver(person, {
        kind: "message", from: { name: "DmzBot" }, notify: "incident",
        title: serverLine(language, "server.org.orphanTitle"),
        text: serverLine(language, "server.org.orphanNotice", { name }),
      });
    },
  });
  readUnitReachWith({ read: () => reach.read(), write: (person, reach) => { write(person, [{ op: "set_reach", reach }], { via: "bot" }); changed(); } });
  const orgBots: OrgBots = {
    all: () => deps.store().bots,
    unconnected: (person, botId, unitId) => unconnected(person, botId, unitId),
    may: (person, botId, from, to) => {
      const everyBot = holdsEveryBot(person);
      const managesUnit = (unit: string) => deps.identity.manages.managesUnit(person, unit);
      return mayMoveBot({ everyBot, managesBot: everyBot || respondsForBot(person, botId), managesUnit }, from, to);
    },
    stage: (botId, unitId) => void (guardMove(botId, unitId), staged.set(botId, unitId)),
    unstage: () => staged.clear(),
    place: (person, botId, at) => {
      const bot = deps.store().bot(botId);
      const before = bot && { unitId: bot.unitId ?? null, subgroups: bot.unitSubgroups === true };
      place(botId, at);
      if (bot && before && (before.unitId !== at.unitId || before.subgroups !== at.subgroups)) recordByAgent(person, bot, before, at);
    },
  };
  /** For what tells the activity log itself, or for nobody to be told of. */
  const write = createStructureWrites({
    org: host, bots: { ...orgBots, place: (_person, botId, at) => void place(botId, at) }, personId: (person) => deps.identity.people.byKey(person)!.id,
    changes: { recordChange: (change) => deps.identity.studio.changes.recordChange(change) },
  });
  type ForBots = NonNullable<ReturnType<OrgSetupRequestsDeps["studio"]>> & { reads(auth: RequestAuth & { kind: "session" }, bot: BotRecord): boolean; asks(botId: string): boolean };
  let studio: ForBots | null = null;
  const botsSeenBy = (person: string) => {
    const visible = studio?.viewer(person)?.visible;
    return visible ? deps.store().bots.filter((bot) => visible.bot(bot.id)) : [];
  };
  const requests = createOrgSetupRequests({
    org: host,
    changes: {
      recordChange: (change) => deps.identity.studio.changes.recordChange(change),
      find: (id) => deps.identity.studio.changes.find(id),
      undone: (id, by) => deps.identity.studio.changes.undone(id, by),
    },
    personId: (person) => deps.identity.people.byKey(person)!.id,
    studio: () => studio,
    bots: orgBots,
    language: deps.language,
    store: {
      messagesFor: (threadId) => deps.store().messagesFor(threadId),
      appendMessage: (threadId, message) => deps.store().appendMessage(threadId, message),
      patchMessage: (threadId, id, patch) => deps.store().patchMessage(threadId, id, patch),
    },
  });
  serveGroupAsks(async (ask) => requests.pending(ask));
  readBotResponsibilityWith((id) => deps.store().bot(id) ?? undefined, (person, unitId) => deps.identity.manages.respondsFor(person, unitId));
  readPersonOrgWith((person) => {
    try {
      return host.managesAny(person);
    } catch {
      return false;
    }
  });
  const readPeople = () => configureUnitAccess({
    read: () => deps.identity.org.read(),
    active: () => ({ has: (id) => deps.identity.people.byId(id)?.state === "active" }),
    name: (id) => deps.identity.people.chosenNameOf(personKeyOf(id)),
  });
  readPeople();
  deps.identity.onPersonChanged(() => {
    readPeople();
    accessChanged();
    host.noticeOrphans();
    studioChanged();
  });
  /** A check of a plan runs and rolls back (org-setup-requests.ts): only a version that moved changed anything. */
  let version = host.version();
  const changed = () => {
    // A plan may move a bot, which the structure's version does not count.
    const moved = rooms.sync();
    settleReleases();
    if (host.version() === version && !moved) return;
    version = host.version();
    announce();
    deps.accessChanged();
  };

  /** For a change that moves no version of the structure and still changes what the screens show. */
  const told = () => {
    settleReleases();
    version = host.version();
    announce();
    accessChanged();
  };

  const ownerKey = (bot: BotRecord): string | null => {
    const owner = botOwner(bot);
    return owner && isPersonKey(owner) ? owner : null;
  };

  const record: Parameters<typeof createBotUnitRoutes>[0]["record"] = (auth, row) => {
    if (auth.kind !== "session") return;
    const label = deps.identity.people.byKey(personKey(auth.session))?.name ?? "";
    appendAdminAction(deps.dataDir, { ...row, actor: { kind: "session", sessionId: auth.session.id, label } });
  };
  /** The screen's Activity row for a change of group a bot made for this person, who holds no session here. */
  const recordByAgent = (person: string, bot: { id: string; name: string }, before: { unitId: string | null; subgroups: boolean }, after: { unitId: string | null; subgroups: boolean }) =>
    appendAdminAction(deps.dataDir, { category: "visibility", action: "unit.update", target: { kind: "bot", id: bot.id, name: bot.name }, before, after,
      actor: { kind: "session", sessionId: "", userId: person, label: deps.identity.people.byKey(person)?.name ?? "" } });
  /** A new bot made straight into a group: who may, what it starts with, and the trail a move leaves. */
  const newBot: NewBotUnit = {
    refusal(auth, unitId) {
      if (auth.kind !== "session") return { status: 403, body: permissionRefusal("bots.manage") };
      if (!host.units().some((unit) => unit.id === unitId)) return { status: 404, body: { error: "there is no such group" } };
      const everyBot = may(auth, "bots.manage");
      const managesUnit = (unit: string) => deps.identity.manages.managesUnit(personKey(auth.session), unit);
      if (!mayMoveBot({ everyBot, managesBot: everyBot, managesUnit }, null, unitId)) return { status: 403, body: permissionRefusal("bots.manage") };
      if (!deps.identity.org.read().people.get(unitId)?.size) return { status: 409, body: { error: "a group with bots and no members needs a responsible" } };
      return null;
    },
    startsWith: (unitId) => host.startsWith(unitId),
    placed(auth, bot, unitId) {
      if (auth.kind !== "session") return;
      write(personKey(auth.session), [{ op: "move_bot", bot: bot.id, group: unitId }], { born: [bot.id] });
      record(auth, { category: "visibility", action: "unit.update", target: { kind: "bot", id: bot.id, name: bot.name }, before: { unitId: null, subgroups: false }, after: { unitId, subgroups: false } });
      told();
    },
  };

  /** Who may put a new bot in the group, asked for each person it rests on (ADR 0012). */
  const refusedFor = ({ unitId, by }: { unitId: string; by: readonly string[] }): string | null => {
    if (!host.units().some((unit) => unit.id === unitId)) return "There is no such group.";
    if (!deps.identity.org.read().people.get(unitId)?.size) return "A group with bots and no members needs a responsible.";
    const may = by.every((key) => holdsEveryBot(key) && deps.identity.manages.managesUnit(key, unitId));
    return may ? null : "Putting a new bot in this group takes permission to manage every bot, for who asks and for this bot's owner.";
  };
  const groupedCreation = {
    groupRefusal: refusedFor,
    /** For a team setup: where a coordinator that is no lead puts a new bot, its own group (ADR 0033). Nothing to
     * place, or a lead: nothing. Refused as create-bot is. */
    ownGroup(capability: Parameters<AgentDenials["deny"]>[0] & { generation: string; actor?: string }, plan: unknown) {
      const bot = deps.store().bot(capability.botId)!;
      const operations = (plan as { operations?: unknown } | null)?.operations;
      const creates = Array.isArray(operations) && operations.some((one) => (one as { action?: unknown })?.action === "create");
      if (teamPowers(bot) || !bot.unitId || !creates) return {};
      const placed = groupedCreation.forLead(capability, bot.unitId);
      return "error" in placed ? placed : { group: placed.group };
    },
    groupPlaced({ unitId, by }: TeamSetupGroup, bot: { id: string; name: string }) {
      write(by[0]!, [{ op: "move_bot", bot: bot.id, group: unitId }], { via: "bot", born: [bot.id] });
      recordByAgent(by[0]!, bot, { unitId: null, subgroups: false }, { unitId, subgroups: false });
      told();
    },
    /** For a create-bot call: where the bot goes, null when it goes in no group. A coordinator that is no lead
     * creates in its own group and nowhere else (ADR 0033). */
    forCreate(capability: Parameters<AgentDenials["deny"]>[0] & { generation: string; actor?: string }, reference: unknown) {
      const bot = deps.store().bot(capability.botId)!;
      if (teamPowers(bot)) return reference === undefined ? null : groupedCreation.forLead(capability, reference);
      const placed = groupedCreation.forLead(capability, reference ?? bot.unitId);
      return "error" in placed || placed.group.unitId === bot.unitId ? placed : { status: 403, error: "A new bot goes in your group." };
    },
    /** For the lead's create-bot call: the group it names, or why not. Nobody in the conversation: refused and told. */
    forLead(capability: Parameters<AgentDenials["deny"]>[0] & { generation: string; actor?: string }, reference: unknown) {
      const bot = deps.store().bot(capability.botId)!, actor = capability.actor;
      if (!actor || !deps.identity.people.isActive(actor) || deps.unattended(capability.threadId, capability.generation)) {
        deps.denials.deny(capability, "org.manage", "actor-lacks", "POST /api/internal/create-bot");
        return { status: 403, error: NO_PERSON };
      }
      const wanted = String(reference).trim();
      const named = host.units().filter((unit) => unit.name.toLocaleLowerCase() === wanted.toLocaleLowerCase());
      const unit = host.units().find((each) => each.id === wanted) ?? (named.length === 1 ? named[0] : undefined);
      if (!unit) return { status: 404, error: "There is no such group, or more than one has that name: use its id." };
      const owner = ownerKey(bot), by = owner && owner !== actor ? [actor, owner] : [actor];
      const error = refusedFor({ unitId: unit.id, by });
      if (error) return { status: 403, error };
      const { modelSelection, approvalMode, capabilityProfile } = host.startsWith(unit.id);
      return { modelSelection, group: { unitId: unit.id, name: unit.name, by, ...(approvalMode ? { approvalMode } : {}), ...(capabilityProfile ? { capabilityProfile } : {}) } };
    },
  };

  const orgRoutes = createOrgRoutes({ org: host, write, changed });
  const unitRoutes = createBotUnitRoutes({
    bot: (id) => deps.store().bot(id),
    move: (person, bot, { unitId, subgroups }) => void write(person, [{ op: "move_bot", bot: bot.id, group: unitId ?? "none", ...(unitId === null ? {} : { subgroups }) }]),
    answered: (unitId) => (deps.identity.org.read().people.get(unitId)?.size ?? 0) > 0,
    living: (unitId) => host.units().some((unit) => unit.id === unitId),
    managesUnit: (person, unitId) => deps.identity.manages.managesUnit(person, unitId),
    gains,
    gainsUnder(auth, unitId, parentId) {
      const read: BotRecord[] = [], unread: BotRecord[] = [];
      for (const bot of deps.store().bots) if (!bot.hidden) (studio?.reads(auth, bot) ? read : unread).push(bot);
      return { gains: gainsUnder(unitId, parentId, read), hidden: gainsUnder(unitId, parentId, unread).length > 0 };
    },
    record,
    // Opening a bot to the subgroups moves no version, so every change here is told.
    changed: told,
  });

  /** Where an imported team template lands for who may change the structure (2026-12-13-11 F6b): a new group at the
   * root, under a name no group there has, with the importer as its only responsible. Nothing of the file but the name
   * chooses anything. Null for anyone else, whose import stays a group. */
  const groupShared = (unitId: string, person: string | undefined) => {
    const coordinator = deps.identity.org.read().coordinators.get(unitId);
    let context: string | undefined;
    try {
      context = person ? host.context(person, unitId).text || undefined : undefined;
    } catch (error) {
      if (!(error instanceof OrgError)) throw error;
    }
    return { context, coordinator };
  };
  const templateGroup = (person: string) => {
    if (deps.identity.people.permissionsOf(person)?.has("org.manage") !== true) return null;
    return (wanted: string) => {
      const taken = new Set(host.units().filter((unit) => unit.parentId === null).map((unit) => unit.name.toLocaleLowerCase()));
      const name = takeImportName(wanted, taken, ORG_LIMITS.name);
      return {
        name,
        /** Once the imported bots are all here: the group, them in it and what the person agreed to, or nothing. */
        take(botIds: readonly string[], agreed: { context?: string; coordinator?: string }): void {
          const group = "the template's";
          write(person, [
            { op: "create_group", name, as: group }, { op: "add_person", group, person: deps.identity.people.byKey(person)!.id, role: "responsible" },
            ...botIds.map((bot) => ({ op: "move_bot" as const, bot, group })),
            // Only what the person read and sent back (ADR 0033).
            ...(agreed.context === undefined ? [] : [{ op: "set_group_context" as const, group, text: agreed.context }]),
            ...(agreed.coordinator === undefined ? [] : [{ op: "set_coordinator" as const, group, bot: agreed.coordinator }]),
          ], { born: botIds });
          changed();
        },
      };
    };
  };

  /** The groups a team backup carries and restores (2026-12-13-11 R1c): only for who may change the structure. */
  const backupStructure = (auth: RequestAuth) => {
    if (auth.kind !== "session" || !may(auth, "org.manage")) return null;
    const person = personKey(auth.session);
    const structure = teamBackupStructure({
      host, person, personId: deps.identity.people.byKey(person)!.id,
      bot: (id) => deps.store().bot(id),
      write,
    });
    return {
      read: structure.read,
      write(...args: Parameters<typeof structure.write>) {
        const answersFor = structure.write(...args);
        changed();
        return answersFor;
      },
    };
  };

  /** Beside a teammate in list_bots, for a bot that is in a group itself. */
  const peerGroup = (sender: { unitId?: string }, peer: { id: string; unitId?: string }): { group?: string; coordinator?: true } => {
    if (!sender.unitId || !peer.unitId) return {};
    const org = deps.identity.org.read(), name = org.units.get(peer.unitId)?.name;
    if (name === undefined) return {};
    return { group: name, ...(org.coordinators.get(peer.unitId) === peer.id ? { coordinator: true as const } : {}) };
  };

  return {
    peerGroup,
    templateGroup,
    groupShared,
    backupStructure,
    newBot,
    /** Once, when everything that listens to the releases is up: from here on, a change of group is news. */
    settleReleases,
    groupedCreation,
    /** Puts every group's room back in step with its group; asked at boot. */
    syncRooms: () => void rooms.sync(),
    /** What a person is shown of the groups (`GET /api/org`). */
    view: host.view,
    /** What the Studio's operations (studio-host.ts) take from here. */
    studio: {
      host, bots: orgBots, language: deps.language, changed: told, write,
      /** Once, by the Studio's host: from then on a bot arranges, and finds the bots its person sees. */
      forBots: (next: ForBots) => { studio = next; },
      /** Every bot, where the plan being run would leave it. */
      placed: () => deps.store().bots.map((bot) => (staged.has(bot.id) ? { ...bot, unitId: staged.get(bot.id) ?? undefined } : bot)),
      hasContext: (unitId: string) => Boolean(contexts.read(unitId)?.text.trim()),
    },
    openRoom: rooms.open,
    mayOpenRoom: (auth: RequestAuth, unitId: string): boolean => auth.kind === "session" && unitReaders(unitId).includes(personKey(auth.session)),
    routes: async (ctx: RouteContext) => {
      const answered = await unitRoutes(ctx);
      return answered === PASS ? orgRoutes(ctx) : answered;
    },
    /** The team setup routes of one internal call; mount them before the lead's. */
    internal(call: OrgCall) {
      const turn = (): OrgTurn => {
        call.requireActive();
        const { botId, threadId, generation, actor } = call.capability;
        const store = deps.store(), bot = store.bot(botId)!;
        const active = actor && deps.identity.people.isActive(actor) ? actor : undefined;
        return {
          botId, thread: threadId, ...(active ? { actor: active } : {}), owner: ownerKey(bot),
          unattended: deps.unattended(threadId, generation) || !call.owns(botId, threadId),
          chief: holdsTeamTools(bot), readOutside: deps.readOutside?.(threadId) === true,
          ...(store.groupByThread(threadId) ? { from: { botId, name: bot.name, color: bot.color } } : {}),
        };
      };
      return createInternalOrgRoutes({
        org: host, requests, turn, closed: call.closed, changed, bots: botsSeenBy, readBody: call.readBody,
        deny: () => deps.denials.deny(call.capability, "org.manage", "actor-lacks", "POST /api/internal/team-setup-requests"),
        decided: ({ botId, thread }, { requestId, detail, applied }) => appendDecision(deps.dataDir, {
          threadId: thread, requestId, botId, tool: "set_up_org", summary: detail, decision: applied ? "auto-approved" : "card-shown", source: applied ? "profile" : "no-grant",
        }),
      });
    },
    /** The `groups` of a lead's catalog, when its person manages any. */
    catalog(actor: string | undefined) {
      return actor && deps.identity.people.isActive(actor) && host.managesAny(actor) ? orgCatalog(host, actor, botsSeenBy(actor)) : undefined;
    },
    answer: (args: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }) => {
      const answered = requests.respond({ ...args, person: askerOf(args.auth) });
      changed();
      return answered;
    },
    undo: (threadId: string, requestId: string, person: string | null | undefined) => {
      const undone = requests.undo({ threadId, requestId, person: person ?? undefined });
      changed();
      return undone;
    },
  };
}
