// What the Studio's reading (server/studio/view.ts) takes from this server: the functions its other screens ask.
import type { BotAccess } from "../../shared/bot-access.ts";
import { readGeneralContext } from "../general-context.ts";
import { createResourceRelease, type ResourceReleaseDeps } from "../resource-release.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { botChangeRows } from "../admin-activity.ts";
import { onConfigSaved } from "../config.ts";
import { messengerFamily, type MessengerFamilyDeps } from "../messengers/operations.ts";
import { messengerGroupFamily, type MessengerGroupFamilyDeps } from "../messengers/group-operations.ts";
import { triggerFamily, type TriggerFamilyDeps } from "../messengers/trigger-operations.ts";
import { eventChannelFamily, type EventChannelFamilyDeps } from "../event-channels/studio-operations.ts";
import { memoryTopics } from "../memory-store.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { applyPause, type BotHoldRouteDeps } from "../routes/bot-holds.ts";
import { refusedSkills, shownSkills, type BotSkillsRouteDeps } from "../routes/bot-skills.ts";
import { createStudioRoutes } from "../routes/studio.ts";
import { createLinkTargets } from "../studio/link-targets.ts";
import { createStudioHistory } from "../studio/history-reader.ts";
import type { Store } from "../store.ts";
import { createStudioOperations, StudioRefusal } from "../studio/apply.ts";
import { createStudioMarks, markingApply } from "../studio/marks.ts";
import { createStudioAsks } from "../studio/asks.ts";
import type { BotRecord } from "../store.ts";
import { respondsForBot } from "../bot-responsibility.ts";
import { heldToFloor } from "./bot-floor.ts";
import type { ChannelsDeps } from "../studio/channels.ts";
import type { ConnectionRequests } from "../connection-requests.ts";
import { connectionsOf } from "../../shared/connections.ts";
import { connectionFamily } from "../studio/connection-operations.ts";
import type { PersonChannelsDeps } from "../studio/person-channels.ts";
import { choiceFamily, skillStamp } from "../studio/choice-operations.ts";
import { linkFamily } from "../studio/link-operations.ts";
import { skillKind } from "../studio/items.ts";
import { arrangeFamily } from "../studio/arrange-operations.ts";
import type { Changes } from "../studio/changes.ts";
import { groupFamily } from "../studio/group-operations.ts";
import { createImpact, readsBot } from "../studio/impact.ts";
import type { Layout } from "../studio/layout.ts";
import { createOperations } from "../studio/operations.ts";
import { resourceFamily } from "../studio/resource-operations.ts";
import { audienceFamily } from "../studio/audience-operations.ts";
import { readStructure, type StudioViewer } from "../studio/structure.ts";
import { readImportedSkills, setImportedSkillEnabled } from "../imported-skills.ts";
import { setNativeSkillEnabled } from "../native-skill-choices.ts";
import { listBotSkillsWithOrigin, setSkillEnabled } from "../skills.ts";
import { setLibrarySkillOptOut, skillsLibraryEnabled } from "../skill-library.ts";
import { mayManageUnit, unitLevel } from "../unit-audience.ts";
import type { createManages } from "../identity/manages.ts";
import type { createOrgSetupHost } from "./org-setup-host.ts";
import { studioView, studioViewNow, type StudioDeps } from "../studio/view.ts";
import type { AutomationsDeps } from "../studio/automations.ts";
import type { TeamComputers } from "../team-computers.ts";
import { unitLine } from "../unit-grants.ts";
import type { createAgentLinkViewHost } from "./agent-link-view.ts";
import type { EventChannelHost } from "./event-channel-host.ts";
import { studioChanged } from "../studio/live.ts";

/** Of the settings, what the reading shows: the servers, the switch of the skills library and the company's name. */
const OF_CONFIG = ["mcpServers", "features", "computerName"] as const;

export interface StudioHostDeps extends Pick<StudioDeps, "company" | "holds">, Pick<BotSkillsRouteDeps, "cfg" | "listBotSkills" | "readBotSkillFile"> {
  store: Pick<Store, "bot" | "bots" | "patchBot" | "profileOff">;
  identity: { org: Pick<Org, "read" | "reading">; people: Pick<PeopleDirectory, "byKey" | "permissionsOf" | "everyone" | "nameOf">; manages: Pick<ReturnType<typeof createManages>, "managesUnit">; studio: { layout: Layout; changes: Changes } };
  org: Pick<ReturnType<typeof createOrgSetupHost>, "view" | "studio">;
  visible(auth: RequestAuth): VisibleSet;
  resources: ResourceReleaseDeps & { grants: Pick<ResourceGrants, "list" | "granted" | "atOnce" | "gains" | "losses">; appReleased(botId: string, slug: string, granted?: ResourceGrants["granted"]): boolean };
  computers: Pick<TeamComputers, "forBot">;
  links: Pick<ReturnType<typeof createAgentLinkViewHost>, "listed" | "ends" | "personalOwner" | "active" | "seen" | "studio">;
  channels: Pick<EventChannelHost, "channels" | "views" | "changes">;
  /** The mandates of the automations: each is read while whoever gave it is still its author. */
  mandates: EventChannelFamilyDeps["mandates"];
  /** Tells that person's own screens that there is a mark of what a bot did for them (studio/marks.ts). */
  marked(person: string, id: string): void;
  automations: AutomationsDeps;
  /** The channels people talk to bots through. Absent: the reading has none, and their operations do not exist. */
  messengers?: Pick<MessengerFamilyDeps, "messengers" | "held" | "disconnect" | "starting" | "offered" | "unreachable" | "phones"> & Pick<ChannelsDeps, "stateOf" | "gaps" | "ownerOf" | "groups">
    & Pick<PersonChannelsDeps, "accounts"> & { grouped: Pick<MessengerGroupFamilyDeps, "groups" | "connectionView" | "leave" | "forget" | "offline" | "present" | "readsAll" | "regrouped" | "list" | "keep"> & { group: MessengerGroupFamilyDeps["names"]["group"] }; triggers: Pick<TriggerFamilyDeps, "triggers" | "followed" | "mandates" | "group" | "down"> & NonNullable<ChannelsDeps["triggers"]> };
  /** What bots are missing: what is connected no longer is. */
  connectionRequests: Pick<ConnectionRequests, "close" | "openFor">;
  /** The pauses as their own route makes them. */
  pauses: Pick<BotHoldRouteDeps, "holds" | "groups" | "stop" | "audit">;
  /** A row of the admin activity log. */
  record(auth: RequestAuth, row: ReturnType<typeof botChangeRows>[number]): void;
  /** Writes and records a bot's sharing as its route does (routes/bot-access.ts). */
  shareBot(auth: RequestAuth, bot: BotRecord, access: BotAccess): void;
}

export function createStudioHost({ store, identity, visible, resources, computers, links, channels, mandates, marked, automations, cfg, listBotSkills, readBotSkillFile, company, org, holds, pauses, record, messengers, connectionRequests, shareBot }: StudioHostDeps) {
  const release = createResourceRelease(resources);
  onConfigSaved((before, after) => {
    if (OF_CONFIG.some((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))) studioChanged();
  });
  const person = (auth: RequestAuth) => (auth.kind === "session" ? personKey(auth.session) : null);
  const personId = (key: string) => identity.people.byKey(key)!.id;
  const studio: StudioDeps = {
    company, org, holds, layout: identity.studio.layout, reading: identity.org.reading,
    person: (key) => identity.people.byKey(key),
    people: identity.people,
    bots: () => store.bots,
    apps: release.companyApps,
    asks: (id) => connectionRequests.openFor(id)?.length ?? 0,
    items: {
      profileOff: store.profileOff ?? (() => []), servers: release.servers, grants: resources.grants, appReleased: resources.appReleased,
      lineOf: (botId) => unitLine(identity.org.read().units, store.bot(botId)?.unitId),
      units: () => [...identity.org.read().units].flatMap(([id, unit]) => (unit.archived ? [] : [{ id, name: unit.name }])),
      skills: (bot, auth, names) => shownSkills({ cfg, listBotSkills, person }, bot, auth, bot.threadId, names),
      memory: memoryTopics,
      computer: (bot) => computers.forBot(bot),
    },
    automations: () => automations,
    eventChannels: () => ({ ...channels, mandateOf: mandates.get, nameOf: identity.people.nameOf, hasBot: (id) => Boolean(store.bot(id)) }),
    ...(messengers ? { channels: () => ({ ...messengers, personId }) } : {}),
    personChannels: () => (messengers ? { messengers: messengers.messengers, accounts: messengers.accounts, everyone: identity.people.everyone } : null),
    links: async (auth) => ({ links: await links.listed(auth) ?? [], ends: links.ends, personalOwner: links.personalOwner }),
  };
  const { host, bots, language, changed, placed, hasContext, forBots } = org.studio;
  const impact = createImpact({
    units: () => identity.org.read().units,
    bots: placed,
    coordinatorOf: (unitId) => identity.org.read().coordinators.get(unitId),
    peopleOf: () => identity.org.read().people,
    grants: resources.grants,
    skills: (bot) => (skillsLibraryEnabled(cfg) ? listBotSkillsWithOrigin(bot, bot.assignedSkills).skills.map((skill) => skill.name) : []),
    computer: (bot) => computers.forBot(bot),
    hasContext: (unitId) => (unitId === null ? Boolean(readGeneralContext()?.text.trim()) : hasContext(unitId)),
    pausedByName: (unitId) => holds.groupPause(unitId).paused,
    pausedItself: (botId) => { const { all, bots: paused } = pauses.holds.state(); return all === true || paused.includes(botId); },
    manages: (viewer, unitId) => (unitId === null ? mayManageUnit(viewer.auth) : identity.manages.managesUnit(viewer.person, unitId)),
    activeLinks: links.active,
    seenLink: (viewer, id) => links.seen(viewer.auth, id),
    language,
  });
  const arranging = arrangeFamily({ layout: identity.studio.layout, tree: (viewer) => readStructure(viewer, studio), transaction: host.transaction, language });
  /** Security: a person who asks through a bot has no session here, so what they read and may do is their profile's as it
   * is now. It serves what they read and what they ask of a bot, and nobody inactive has one. */
  const viewerOf = (key: string): StudioViewer | null => {
    const who = identity.people.byKey(key), permissions = identity.people.permissionsOf(key);
    if (!who || !permissions) return null;
    const auth = { kind: "session", via: "cookie", session: { id: "", label: who.name, userId: who.id, email: who.email, identityPerson: true }, principal: { permissions } } as unknown as RequestAuth;
    return { person: key, auth, visible: visible(auth) };
  };
  forBots({
    family: arranging, impact,
    reads: (auth, bot) => readsBot({ person: personKey(auth.session), auth, visible: visible(auth) }, bot),
    viewer: viewerOf, asks: (id) => (connectionRequests.openFor(id)?.length ?? 0) > 0,
  });
  /** The change with the floor it leaves (bot-floor.ts), or a refusal: nobody goes past what who manages the bot closed,
   * nor turns on an app or a server without managing connections, unless they put back (`back`) what they just took out. */
  const withFloor = (auth: RequestAuth, id: string, next: Partial<BotRecord>, back?: boolean): Partial<BotRecord> => {
    const bot = store.bot(id);
    if (!bot) return next;
    const held = heldToFloor({ people: identity.people, profileOff: store.profileOff ?? (() => []) }, auth, bot, next, { back });
    if (!("patch" in held)) throw new StudioRefusal(403, "denied", "server.org.failed.denied");
    return held.patch;
  };
  const botName = (id: string) => store.bot(id)?.name ?? null;
  const opens = ({ auth }: StudioViewer, { id }: { id: string }, next: Partial<BotRecord>) => { const bot = store.bot(id); return !bot || "patch" in heldToFloor({ people: identity.people, profileOff: store.profileOff ?? (() => []) }, auth, bot, next); };
  const operations = createStudioOperations({
    families: [
      groupFamily({ operations: createOperations({ org: host, bots, language }), impact, changed, heldBots: holds.heldBots, stop: pauses.stop }),
      arranging,
      linkFamily({ ...links.studio, language }),
      ...(messengers ? [messengerFamily({
        ...messengers, transaction: host.transaction, personId, language, changed,
        names: { bot: (id) => store.bot(id)?.name ?? null, unit: (id) => identity.org.read().units.get(id)?.name ?? null },
      }), messengerGroupFamily({ ...messengers.grouped, transaction: host.transaction, personId, language, changed, names: { bot: (id) => store.bot(id)?.name ?? null, group: messengers.grouped.group } }), triggerFamily({ ...messengers.triggers, messengers: messengers.messengers, transaction: host.transaction, personId, language, changed, botName })] : []),
      eventChannelFamily({ ...channels, mandates, botName, unitName: (id) => identity.org.read().units.get(id)?.name ?? null, language, changed }),
      connectionFamily({
        bots: () => store.bots, language, profileOff: store.profileOff ?? (() => []), responds: respondsForBot,
        save({ auth }, { id }, next, back) {
          const before = structuredClone(store.bot(id)) as unknown as Record<string, unknown>, patch = withFloor(auth, id, next, back), saved = store.patchBot(id, patch);
          if (saved) connectionRequests.close(id, connectionsOf(saved));
          if (saved && !saved.defaultBot?.person) for (const row of botChangeRows(saved, before, saved as unknown as Record<string, unknown>, Object.keys(patch))) record(auth, row);
          studioChanged();
        },
        denied({ auth }, bot, items) {
          if (!bot.defaultBot?.person) record(auth, { category: "bot", action: "bot.connect-denied", target: { kind: "bot", id: bot.id, name: bot.name }, changed: [...items] });
        },
      }),
      choiceFamily({
        bots: () => store.bots, language, opens,
        apps: {
          connected: async () => [...await resources.connectedApps(), ...resources.personApps()], released: resources.appReleased, eachPersons: (app) => resources.personApps().includes(app),
          save({ auth }, { id, connectorScopes, connectorTools }, next, back) {
            const { managerLimits } = store.bot(id) ?? {}, before = structuredClone({ connectorScopes, connectorTools, managerLimits });
            const patch = withFloor(auth, id, next, back), saved = store.patchBot(id, patch);
            if (saved && !saved.defaultBot?.person) for (const row of botChangeRows(saved, before, { ...next, managerLimits: saved.managerLimits })) record(auth, row);
          },
        },
        skills: {
          find({ auth }, bot, name) {
            const { skills, library = [] } = shownSkills({ cfg, listBotSkills, person }, bot, auth, bot.threadId), skill = skills.find((one) => one.name === name);
            if (!skill) return refusedSkills(bot, library).some((one) => one.name === name) ? { name, kind: "library", blocked: true, stamp: "" } : null;
            const kind = skillKind(skill);
            if (!kind) return null;
            // What passes on a library skill is not the bot's: only its own refusal of it is.
            return kind === "library" ? { name, kind, blocked: false, stamp: "" } : { name, kind, blocked: !skill.enabled, stamp: skillStamp(skill.sha256, kind === "imported" ? readImportedSkills()[name]?.filesSha256 : skill.importedAt) };
          },
          text: ({ auth }, bot, name) => readBotSkillFile(bot, name, { threadId: bot.threadId, person: person(auth) }),
          set({ auth }, bot, { name, kind }, blocked) {
            const result = kind === "library" ? setLibrarySkillOptOut(bot.id, name, blocked)
              : kind === "own" ? setSkillEnabled(bot.id, name, !blocked) : kind === "imported" ? setImportedSkillEnabled(bot.id, name, !blocked) : setNativeSkillEnabled(bot.id, name, !blocked);
            if (result && "error" in result) return false;
            studioChanged();
            // As the bot's skill routes leave it.
            if (!bot.defaultBot?.person) record(auth, { category: "bot", action: kind === "library" && blocked ? "skill.delete" : "skill.update", target: { kind: "bot", id: bot.id, name: bot.name }, changed: [name] });
            return true;
          },
        },
      }),
      audienceFamily({
        bot: (id) => store.bot(id), language, write: ({ auth }, id, access) => shareBot(auth, store.bot(id)!, access),
        personName: (entry) => identity.people.byKey(entry)?.name ?? null, isActive: (entry) => identity.people.byKey(entry)?.state === "active",
        email: (entry) => identity.people.byKey(entry)?.email, manages: (entry) => identity.people.permissionsOf(entry)?.has("bots.manage") === true,
        group(bot, entry) {
          const responds = respondsForBot(entry, bot.id), level = responds ? "edit" as const : unitLevel(bot, identity.people.byKey(entry)?.email, entry);
          return level === "none" ? null : { level, responds, name: identity.org.read().units.get(bot.unitId!)?.name ?? "" };
        },
      }),
      resourceFamily({
        release, bots: () => store.bots, units: () => identity.org.read().units, cutTakesEffect: resources.cutTakesEffect, language, opens,
        saveServers({ auth }, { id, mcpServers }, next, back) {
          const before = structuredClone(store.bot(id)?.managerLimits), saved = store.patchBot(id, withFloor(auth, id, { mcpServers: next }, back));
          // A person's own bot is not the team's: what they do with it is never an admin's to read.
          if (saved && !saved.defaultBot?.person) for (const row of botChangeRows(saved, { mcpServers, managerLimits: before }, { mcpServers: next, managerLimits: saved.managerLimits })) record(auth, row);
        },
        pauses: {
          paused: (kind, id) => (kind === "unit" ? holds.groupPause(id).paused : pauses.holds.state().bots.includes(id)),
          manages: pauses.groups.manages,
          set: ({ auth }, pause) => applyPause(pauses, pause, auth).stopped,
        },
      }),
    ],
    changes: identity.studio.changes, version: host.version, personId,
    nodeName: (viewer, node) => readStructure(viewer, studio).nodes.find((one) => one.id === node)?.name ?? null,
    /** Security: what the request came with and the profile still gives: a permission given meanwhile waits for the next. */
    asNow({ person: key, auth }) {
      const permissions = identity.people.permissionsOf(key);
      if (!permissions || auth.kind !== "session" || !auth.principal) return null;
      const held = auth.principal.permissions, now: RequestAuth = { ...auth, principal: { ...auth.principal, permissions: new Set([...permissions].filter((one) => held.has(one))) } };
      return { person: key, auth: now, visible: visible(now) };
    },
  });
  const viewer = (auth: Extract<RequestAuth, { kind: "session" }>): StudioViewer => ({ person: personKey(auth.session), auth, visible: visible(auth) });
  const marks = createStudioMarks({ tell: marked }), asks = createStudioAsks();
  /** Whether the node is nowhere any more; of a kind not asked here, it is taken to be there, and so is left out. */
  const gone = (node: string): boolean => {
    const at = node.indexOf(":"), kind = node.slice(0, at), id = node.slice(at + 1);
    if (kind === "bot") return !store.bot(id);
    if (kind === "unit") return identity.org.read().units.get(id)?.archived !== false;
    return kind === "channel" && messengers !== undefined && !messengers.messengers.channels().some((one) => one.id === id);
  };
  const history = createStudioHistory({
    changes: identity.studio.changes, view: (viewer) => studioView(viewer, studio), groups: (key) => org.view(key).units,
    linkEnded: (id) => links.studio.store.get(id)?.state === "ended", gone, personName: identity.people.nameOf, personId, language,
  });
  return {
    operations, viewer, viewerOf,
    routes: createStudioRoutes({ studio, operations, marks, asks, history, language, linkTargets: createLinkTargets({ nodes: async (viewer) => (await studioView(viewer, studio, new Set())).nodes, personalOwner: links.personalOwner, personId, preview: operations.preview, language }), viewer }),
    /** What the tool of a bot's turn takes (studio-tool-host.ts). */
    tool: { operations: markingApply(operations, identity.studio.changes, marks), marks, viewer: viewerOf, read: (viewer: StudioViewer) => studioView(viewer, studio),
      history, changes: identity.studio.changes, asks },
    /** What a message's selection is read by (studio-focus-host.ts). */
    focus: { viewer: viewerOf, read: (viewer: StudioViewer) => studioViewNow(viewer, studio) },
  };
}
export type StudioHost = ReturnType<typeof createStudioHost>;
