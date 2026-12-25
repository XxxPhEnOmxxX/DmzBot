// The groups, wired into the server (ADR 0014): the screen's routes, a bot's group, the bot's two tools, the answer and
// Undo of their cards, what the groups give each person, and the notice for a group left with no responsible.

import { botOwner } from "../../shared/bot-owner.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { chiefLevel, readPersonOrgWith } from "../chief-level.ts";
import { appendAdminAction } from "../admin-activity.ts";
import { appendDecision } from "../decision-log.ts";
import type { createManages } from "../identity/manages.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { createOrgSetupRequests } from "../org-setup-requests.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createBotUnitRoutes, mayMoveBot } from "../routes/bot-unit.ts";
import { createInternalOrgRoutes, orgCatalog, type OrgTurn } from "../routes/internal-org.ts";
import { createOrgRoutes } from "../routes/org.ts";
import { PASS, type RouteContext } from "../routes/pass.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import { configureUnitAccess, unitReaders } from "../unit-access.ts";
import { createUnitRooms } from "../unit-rooms.ts";
import { createUnitReach, readUnitReachWith } from "../unit-reach.ts";
import { createUnitWall } from "../unit-wall.ts";
import { setUnitWall } from "../peer-roster.ts";
import { configureUnitContext, createUnitContexts } from "../unit-context.ts";
import type { AutomationLog } from "./automation-log.ts";
import type { AgentDenials } from "./agent-denials.ts";
import { readBotResponsibilityWith, respondsForBot } from "../bot-responsibility.ts";
import { askerOf } from "./event-channel-view.ts";
import { createOrgHost } from "./org-host.ts";

export interface OrgSetupHostDeps {
  dataDir: string;
  identity: {
    org: Org;
    manages: ReturnType<typeof createManages>;
    people: PeopleDirectory;
    onPersonChanged(listener: (personIds: string[]) => void): () => void;
  };
  store(): Pick<Store, "bot" | "bots" | "groups" | "createGroup" | "patchGroup" | "patchBot" | "groupByThread" | "messagesFor" | "appendMessage" | "patchMessage">;
  log: AutomationLog;
  denials: Pick<AgentDenials, "deny">;
  unattended(threadId: string, generation: string): boolean;
  inbox(): { deliver(to: string, delivery: { kind: "message"; from: { name: string }; text: string; title: string; notify: "incident" }): unknown };
  language(person: string): string | undefined;
  /** Who reads which bot changed: views are forgotten and members' streams start again. */
  accessChanged(): void;
  announce(frame: { kind: "org"; version: number; unitId?: string }): void;
}

/** What the internal block of one call hands in. */
export interface OrgCall {
  capability: { botId: string; threadId: string; generation: string; actor?: string };
  /** Throws once the turn that asks is over. */
  requireActive(): void;
  /** The internal block's shared body reader. */
  readBody(): Promise<unknown>;
  /** Whether the conversation is still this bot's. */
  owns(botId: string, threadId: string): boolean;
}

export function createOrgSetupHost(deps: OrgSetupHostDeps) {
  /** Tells the open screens to read the groups again (src/lib/org-events.ts). */
  const announce = (unitId?: string) => deps.announce({ kind: "org", version: deps.identity.org.read().version, ...(unitId ? { unitId } : {}) });
  /** Where a plan being run would put bots (org-setup-requests.ts), for whoever counts a group's bots meanwhile. */
  const staged = new Map<string, string | null>();
  const place = (botId: string, at: { unitId: string | null; subgroups: boolean }) =>
    deps.store().patchBot(botId, { unitId: at.unitId ?? undefined, unitSubgroups: at.subgroups || undefined });
  const holdsEveryBot = (person: string) => deps.identity.people.permissionsOf(person)?.has("bots.manage") === true;
  const contexts = createUnitContexts();
  configureUnitContext({ contexts, units: () => deps.identity.org.read().units });
  const reach = createUnitReach();
  const rooms = createUnitRooms({ store: deps.store, units: () => deps.identity.org.read().units });
  /** The rooms follow their groups before anyone's view is built again. */
  const accessChanged = () => {
    rooms.sync();
    deps.accessChanged();
  };
  setUnitWall(createUnitWall({ reach: () => reach.read(), units: () => deps.identity.org.read().units, coordinators: () => deps.identity.org.read().coordinators }));
  const host = createOrgHost({
    contexts,
    contextWritten: announce,
    org: deps.identity.org,
    manages: deps.identity.manages,
    people: deps.identity.people,
    reach,
    botUnit: (botId) => deps.store().bot(botId)?.unitId,
    roomFor: (person, unitId) => unitReaders(unitId).includes(person) && deps.identity.people.permissionsOf(person)?.has("rooms.create") === true && deps.store().bots.some((bot) => bot.unitId === unitId && !bot.hidden && !bot.defaultBot),
    botsIn: (unitId) => deps.store().bots.filter((bot) => (staged.has(bot.id) ? staged.get(bot.id) : bot.unitId) === unitId).length,
    movable: (person) => {
      const every = holdsEveryBot(person);
      return deps.store().bots.filter((bot) => !bot.defaultBot && (every || (bot.unitId && deps.identity.manages.managesUnit(person, bot.unitId))))
        .map((bot) => ({ id: bot.id, name: bot.name, unitId: bot.unitId ?? null, ...(bot.unitSubgroups ? { subgroups: true as const } : {}) }));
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
  readUnitReachWith({ read: () => reach.read(), write: (person, next) => { host.setReach(person, next); changed(); } });
  const requests = createOrgSetupRequests({
    org: host,
    bots: {
      all: () => deps.store().bots,
      may: (person, botId, from, to) => {
        const everyBot = holdsEveryBot(person);
        const managesUnit = (unit: string) => deps.identity.manages.managesUnit(person, unit);
        return mayMoveBot({ everyBot, managesBot: everyBot || respondsForBot(person, botId), managesUnit }, from, to);
      },
      stage: (botId, unitId) => void staged.set(botId, unitId),
      unstage: () => staged.clear(),
      place: (_person, botId, at) => void place(botId, at),
    },
    language: deps.language,
    store: {
      messagesFor: (threadId) => deps.store().messagesFor(threadId),
      appendMessage: (threadId, message) => deps.store().appendMessage(threadId, message),
      patchMessage: (threadId, id, patch) => deps.store().patchMessage(threadId, id, patch),
    },
  });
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
    active: () => new Set(deps.identity.people.active().map((person) => person.id)),
  });
  readPeople();
  deps.identity.onPersonChanged(() => {
    readPeople();
    accessChanged();
    host.noticeOrphans();
  });
  /** A check of a plan runs and rolls back (org-setup-requests.ts): only a version that moved changed anything. */
  let version = host.version();
  const changed = () => {
    // A plan may move a bot, which the structure's version does not count.
    const moved = rooms.sync();
    if (host.version() === version && !moved) return;
    version = host.version();
    announce();
    deps.accessChanged();
  };

  const ownerKey = (bot: BotRecord): string | null => {
    const owner = botOwner(bot);
    return owner && isPersonKey(owner) ? owner : null;
  };

  const orgRoutes = createOrgRoutes({ org: host, changed });
  const unitRoutes = createBotUnitRoutes({
    bot: (id) => deps.store().bot(id),
    patch: (id, patch) => deps.store().patchBot(id, patch),
    answered: (unitId) => (deps.identity.org.read().people.get(unitId)?.size ?? 0) > 0,
    living: (unitId) => host.units().some((unit) => unit.id === unitId),
    managesUnit: (person, unitId) => deps.identity.manages.managesUnit(person, unitId),
    moved: (person, bot, to) => host.moveBot(person, bot, to),
    record: (auth, row) => {
      if (auth.kind !== "session") return;
      const label = deps.identity.people.byKey(personKey(auth.session))?.name ?? "";
      appendAdminAction(deps.dataDir, { ...row, actor: { kind: "session", sessionId: auth.session.id, label } });
    },
    // Opening a bot to the subgroups moves no version, so every change here is told.
    changed: () => {
      version = host.version();
      announce();
      accessChanged();
    },
  });

  return {
    /** Puts every group's room back in step with its group; asked at boot. */
    syncRooms: () => void rooms.sync(),
    openRoom: rooms.open,
    mayOpenRoom: (auth: RequestAuth, unitId: string): boolean => auth.kind === "session" && unitReaders(unitId).includes(personKey(auth.session)),
    routes: async (ctx: RouteContext) => {
      const answered = await unitRoutes(ctx);
      return answered === PASS ? orgRoutes(ctx) : answered;
    },
    /** The team setup routes of one internal call; mount them before the Chief's. */
    internal(call: OrgCall) {
      const turn = (): OrgTurn => {
        call.requireActive();
        const { botId, threadId, generation, actor } = call.capability;
        const store = deps.store(), bot = store.bot(botId)!;
        const active = actor && deps.identity.people.isActive(actor) ? actor : undefined;
        return {
          botId, thread: threadId, ...(active ? { actor: active } : {}), owner: ownerKey(bot),
          unattended: deps.unattended(threadId, generation) || !call.owns(botId, threadId),
          chief: Boolean(chiefLevel(bot)),
          ...(store.groupByThread(threadId) ? { from: { botId, name: bot.name, color: bot.color } } : {}),
        };
      };
      return createInternalOrgRoutes({
        org: host, requests, turn, changed, bots: () => deps.store().bots, readBody: call.readBody,
        deny: () => deps.denials.deny(call.capability, "org.manage", "actor-lacks", "POST /api/internal/team-setup-requests"),
        decided: ({ botId, thread }, { requestId, detail, applied }) => appendDecision(deps.dataDir, {
          threadId: thread, requestId, botId, tool: "set_up_org", summary: detail, decision: applied ? "auto-approved" : "card-shown", source: applied ? "profile" : "no-grant",
        }),
      });
    },
    /** The `groups` of a Chief's catalog, when its person manages any. */
    catalog(actor: string | undefined) {
      return actor && deps.identity.people.isActive(actor) && host.managesAny(actor) ? orgCatalog(host, actor, deps.store().bots) : undefined;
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
