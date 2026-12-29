// Who each routine, webhook, app event and entry channel of server mode belongs to (ADR 0012, item 6): the person who made it, taken
// from the server's own records and never from a request's fields. Its turns act with what that person may do, and it
// is paused while they may not. Security invariant: nothing here keeps a permission; every answer reads identity.db again.
import type { AutomationPause } from "../../shared/routines.ts";
import { atLeast, type BotAccessLevel } from "../../shared/bot-access.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { AutomationEvent } from "./automation-notices.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { asUpkeep, withWholeAuthority } from "../request-context.ts";
import { userErrorThrown } from "../user-errors.ts";

/** Who is making or changing an item: a person themselves, or a bot's turn that person asked for ("" for nobody). */
export interface Editor { person: string; viaBot?: true; /** The server finishing a stopped turn of theirs; never from a request. */ continuation?: true; /** The person taking it over (host/take.ts). */ take?: true; /** Only the server restoring a backup: what it makes is off and waits for this person, who need not edit the bot yet. */ restored?: true; /** Undo of a change that had taken it over: it goes back to this person (kept-changes.ts). */ givesBack?: true; /** They see only its summary (ADR 0027): a change that would make it theirs waits for the take over. */ summaryOnly?: true; /** The turn asking holds words that came through a messenger or from outside: what they write waits for its author. */ unconfirmed?: true; /** On the screen, its author says yes to the words as they were at this `updatedAt`. */ confirms?: number }
/** `messenger` is a link that answers whoever is unknown on a channel (host/messenger-mandate.ts). `external-agent` (host/external-agents.ts) is not made by a person: it takes no permission of an area, only a responsible
 * who reaches its bot. `messenger-trigger` is what wakes a bot from a channel (host/messenger-trigger-authority.ts). */
export const AUTOMATION_KINDS = ["routine", "webhook", "app", "channel", "messenger", "messenger-trigger", "external-agent", "bot-api"] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];
/** A bot's API key pauses and is taken over like the rest, and runs nothing of its own: it is not among the work listed. */
type WorkKind = Exclude<AutomationKind, "bot-api">;
export interface AutomationItem { id: string; name: string; botId: string; unconfirmed?: true; updatedAt?: number; botIds?: readonly string[]; /** Where any one bot of each group will do, instead of every one of `botIds`. */ botGroups?: readonly (readonly string[])[]; createdBy?: string; enabled: boolean; pausedReason?: AutomationPause; continuation?: true; /** What its author has to hold, where it is not the same for all of its kind. */ needs?: Permission; /** Of something of one person's own: only they may have it, and nobody else hears of it. */ home?: string }
/** How a manager lets its items be paused and resumed. */
export interface AutomationSource {
  kind: AutomationKind;
  list(): readonly AutomationItem[];
  /** Turns the item off with the reason, and drops its runs that did not start. */
  pause(id: string, reason: AutomationPause): void;
  /** Takes the reason away and turns the item on again. False when it stays off for something else. */
  resume(id: string): void | false;
  /** Drops the runs that did not start of an item that is already off. */
  cancelQueued(id: string): void;
  /** Ends the runs already at work for the item, whichever source it is of: only the queue that holds runs has this. */
  stopRunning?(id: string): void;
  runs?(): ReadonlyArray<{ id: string; routineId: string; unconfirmed?: true }>;
}

const AREA: Record<Exclude<AutomationKind, "external-agent">, Permission> & { "external-agent"?: undefined } = { routine: "routines.create", webhook: "webhooks.create", app: "webhooks.create", channel: "webhooks.create", messenger: "connectors.manage", "messenger-trigger": "connectors.manage", "bot-api": "webhooks.create" };
const PERSON = /^p_[\w-]{22}$/;

export const editorOf = (auth: RequestAuth): Editor | undefined =>
  auth.kind === "session" ? { person: personKey(auth.session) } : undefined;
/** A button on a chat card: it changes things as a bot does, never reactivating. */
export const cardEditor = (auth: RequestAuth): Editor => botEditor(editorOf(auth)?.person);
export const continuationEditor = (person: string | undefined, unconfirmed = false): Editor => ({ person: person ?? "", continuation: true, ...(unconfirmed ? { unconfirmed } : {}) });
export const botEditor = (actor: string | undefined, unconfirmed = false): Editor => ({ person: actor ?? "", viaBot: true, ...(unconfirmed ? { unconfirmed } : {}) });
/** A saved author as it may be trusted: a person key, or nothing. */
export const savedAuthor = (value: unknown): string | undefined =>
  typeof value === "string" && PERSON.test(value) ? value : undefined;
export const savedPause = (value: unknown): AutomationPause | undefined =>
  value === "no-author" || value === "author-inactive" || value === "author-lacks-permission" || value === "author-lacks-access" || value === "awaiting-author" ? value : undefined;
export const savedUnconfirmed = (value: unknown): true | undefined => (value === undefined || value === null || value === false ? undefined : true);
export const PAUSED_FOR_AUTHORITY = "This is paused until someone with the permission takes it over on screen.";
export const AUTHOR_ONLY = "Only its author, or someone who may take it over, can do this: it takes the permission and edit access to the bot, and another person's private routine is never taken over.";
const WIRING_TAKES_EDIT = "Waking a bot from outside takes edit access to that bot.";
export const refusal = (message: string): Error => Object.assign(new Error(message), { status: 403 });

export interface AutomationAuthorityDeps {
  /** identity.db's people as they are now (identity/people-directory.ts). */
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null };
  /** What this person may do with the bot, by the same visibility that decides whether they talk to it. */
  level?(person: string, botId: string): BotAccessLevel;
  /** Whose private chat the item lives in; null when it is in a shared place. */
  homeOf?(kind: AutomationKind, id: string): string | null;
  /** What was paused, resumed or taken over (host/automation-notices.ts). */
  report?(event: AutomationEvent): void;
  /** Told when a profile or a person changes. */
  watch?: ReadonlyArray<(listener: () => void) => unknown>;
}

/** What `editing` answers, assigned over the item. */
type Claimed = { createdBy?: string; pausedReason?: AutomationPause; enabled?: boolean; continuation?: undefined; returned?: true; unconfirmed?: true | undefined };

export function createAutomationAuthority({ people, level, homeOf, report, watch }: AutomationAuthorityDeps) {
  const sources: AutomationSource[] = [];
  const others: Array<() => AutomationEvent["items"]> = [];
  const removed: Array<(id: string) => void> = [];
  const tellRemoved = (id: string) => { for (const listener of removed) listener(id); };
  const holds = (person: string, kind: AutomationKind, needs?: Permission) => {
    const area = needs ?? AREA[kind];
    return area !== undefined && people.permissionsOf(person)?.has(area) === true;
  };
  /** Why the item may not run now; undefined when it may. */
  const blocked = (kind: AutomationKind, item: { createdBy?: string; botId: string; botIds?: readonly string[]; botGroups?: AutomationItem["botGroups"]; continuation?: true; needs?: Permission }): AutomationPause | undefined => withWholeAuthority(() => {
    if (!item.createdBy) return "no-author";
    const permissions = people.permissionsOf(item.createdBy);
    if (!permissions) return "author-inactive";
    // A continuation is the person's own turn going on, not an automation they made.
    const area = item.needs ?? AREA[kind];
    if (!item.continuation && area && !permissions.has(area)) return "author-lacks-permission";
    const author = item.createdBy, reaches = (botId: string) => !level || atLeast(level(author, botId), "chat");
    const talks = item.botGroups ? item.botGroups.every((group) => !group.length || group.some(reaches)) : (item.botIds ?? [item.botId]).every(reaches);
    return talks ? undefined : "author-lacks-access";
  });
  /** Whether this person may become the author of it, over these bots. */
  const mayTake = (kind: AutomationKind, item: AutomationItem, botIds: readonly string[], person: string) => {
    const home = item.home ?? homeOf?.(kind, item.id) ?? null;
    return holds(person, kind, item.needs) && (home === null || home === person) && botIds.every((botId) => level?.(person, botId) === "edit");
  };
  /** A webhook or an app event is a way in from outside: whoever wires one to a bot takes edit on it, as a channel does. */
  const mayWire = (kind: AutomationKind, botIds: readonly string[], by: Editor | undefined): void => {
    if ((kind === "webhook" || kind === "app") && by?.person && !by.restored && level && !botIds.every((botId) => level(by.person, botId) === "edit")) throw refusal(WIRING_TAKES_EDIT);
  };
  /** What a change does to the mark on an automation's words (ADR 0021, amendment 2026-12-27-84). Security invariant: only
   * its author clears it, on the screen, by saving its words or confirming those they read; a bot's change never does. */
  const marking = (item: AutomationItem, changed: boolean, by: Editor | undefined): { unconfirmed?: true | undefined } => {
    if (by?.confirms !== undefined) {
      if (by.viaBot || by.person !== item.createdBy) throw Object.assign(userErrorThrown("serverError.automation.confirmAuthor"), { status: 403 });
      if (item.updatedAt !== by.confirms) throw Object.assign(userErrorThrown("serverError.automation.confirmChanged"), { status: 409 });
      return { unconfirmed: undefined };
    }
    if (!changed || !by) return {};
    if (by.unconfirmed) return { unconfirmed: true };
    return by.viaBot || by.continuation || by.take || by.givesBack || by.summaryOnly ? {} : { unconfirmed: undefined };
  };
  function judged(kind: AutomationKind, item: AutomationItem, change: { botIds: readonly string[]; changed: boolean; enabled?: boolean }, by: Editor | undefined): Omit<Claimed, "unconfirmed"> {
    mayWire(kind, change.botIds.filter((botId) => botId !== item.botId), by);
    const off = item.pausedReason || blocked(kind, item);
    if (!by) {
      // The server's own rewrite has no person behind it, so what it leaves behind has no author.
      if (change.changed && item.createdBy) return { createdBy: undefined, pausedReason: "no-author", enabled: false, continuation: undefined };
      return change.enabled === true && off ? { enabled: false } : {};
    }
    const own = by.person === item.createdBy;
    const must = () => { if (!mayTake(kind, item, change.botIds, by.person)) throw refusal(AUTHOR_ONLY); };
    // Made to do something else, a continuation is an ordinary routine, with the permission one takes.
    const ordinary = change.changed && item.continuation ? { continuation: undefined } : {};
    if (change.changed && item.continuation && !holds(by.person, kind, item.needs)) throw refusal(AUTHOR_ONLY);
    // Back where it was, whether or not they may run it: the next check pauses it if they may not.
    if (by.givesBack) return { createdBy: by.person, pausedReason: undefined, returned: true, ...ordinary };
    if (own && change.enabled === true && item.pausedReason === "awaiting-author") {
      // Their own, confirmed from the screen: it takes no more than running it did.
      if (by.viaBot || blocked(kind, item)) throw refusal(PAUSED_FOR_AUTHORITY);
      // A way in from outside was restored without that check.
      mayWire(kind, [item.botId], by);
      return { pausedReason: undefined, ...ordinary };
    }
    if (by.take && !own) {
      must();
      return { createdBy: by.person, ...(item.pausedReason ? { pausedReason: undefined } : {}), ...ordinary };
    }
    // Someone else turning on one that waits would run what they never read: they take it over first.
    if (!own && change.enabled === true && item.pausedReason === "awaiting-author") {
      throw refusal(AUTHOR_ONLY);
    }
    /** Makes it theirs without the take over. */
    const claims = () => {
      must();
      if (by.summaryOnly) throw Object.assign(new Error(`You see only its summary, and this change would make it yours. Take it over first (on screen, or POST /api/${kind === "app" ? "app-triggers" : `${kind}s`}/${item.id}/take), then change it.`), { status: 409 });
    };
    if (change.enabled === true && off) {
      if (by.viaBot) throw refusal(PAUSED_FOR_AUTHORITY);
      claims();
      return { createdBy: by.person, pausedReason: undefined, ...ordinary };
    }
    // Turning off one that was paused for its author makes it a person's pause: it does not come back alone.
    const stays = change.enabled === false && item.pausedReason !== "no-author" && item.pausedReason !== "awaiting-author" ? { pausedReason: undefined } : {};
    if (change.changed && !own) {
      claims();
      return { createdBy: by.person, ...(item.pausedReason ? { pausedReason: undefined } : {}), ...ordinary };
    }
    if (change.enabled === true && !item.enabled && !own) must();
    return { ...stays, ...ordinary };
  }
  type Change = AutomationEvent["items"][number];
  const about = (kind: AutomationKind, item: AutomationItem, reason?: AutomationPause): Change =>
    ({ kind, id: item.id, name: item.name, botId: item.botId, ...(item.createdBy ? { author: item.createdBy } : {}), ...(reason ? { reason } : {}), ...(item.home ? { home: item.home } : {}) });
  const settle = (source: AutomationSource, item: AutomationItem, paused: Change[]) => {
    // Restored from a backup, it waits for its author whatever else changes: only they turn it on (team-backup.ts).
    if (item.pausedReason === "awaiting-author") return;
    const reason = blocked(source.kind, item);
    if (reason) {
      // An item the person turned off stays without a reason: the permission coming back must not turn it on.
      if (!item.enabled && !item.pausedReason) source.cancelQueued(item.id);
      else if (item.enabled || item.pausedReason !== reason) {
        const news = item.pausedReason ? undefined : about(source.kind, item, reason);
        source.pause(item.id, reason);
        if (news) paused.push(news);
      }
      // Its turns act for a person who may not have them now, on or off.
      for (const one of sources) one.stopRunning?.(item.id);
    } else if (item.pausedReason && item.pausedReason !== "no-author") {
      if (source.resume(item.id) === false) return;
      report?.({ type: "resumed", items: [about(source.kind, item)] });
    }
  };
  const tell = (items: Change[]) => { if (items.length) report?.({ type: "paused", items }); };
  /** Pauses what lost its authority and resumes what has it back. One item that cannot be saved never stops the rest. */
  const reconcile = () => withWholeAuthority(() => {
    const paused: Change[] = [];
    for (const source of sources) {
      for (const item of source.list()) {
        try { settle(source, item, paused); } catch (error) { console.error(`automations: could not check ${item.id}`, error); }
      }
    }
    for (const check of others) {
      try { paused.push(...check()); } catch (error) { console.error("automations: could not check", error); }
    }
    tell(paused);
  });
  /** The check is the server's, whatever set it off: a GET that made a bot is not what pauses an automation. */
  const checkSoon = () => queueMicrotask(() => asUpkeep("automation-check", reconcile));
  for (const subscribe of watch ?? []) subscribe(() => reconcile());
  const sharing = new Map<string, string>();
  const work = () => sources.filter((source): source is AutomationSource & { kind: WorkKind } => source.kind !== "bot-api");
  return {
    /** A bot changed: checked again only when who may use it did, since bots change with every turn. */
    botChanged(bot: { id: string; access?: unknown; visibility?: unknown } | null | undefined): void {
      if (!bot) return;
      const now = JSON.stringify([bot.access, bot.visibility]);
      if (sharing.get(bot.id) === now) return;
      sharing.set(bot.id, now);
      checkSoon();
    },
    reconcile,
    /** Restored routines that wait for their authors (team-backup.ts). */
    awaiting(items: readonly AutomationItem[], kind: AutomationKind = "routine"): void { tell(items.map((item) => about(kind, item, "awaiting-author"))); },
    register(source: AutomationSource): void { sources.push(source); },
    /** What keeps its own record of a lost authority: asked at each check, it answers only what is news. */
    alsoWatch(check: () => AutomationEvent["items"]): void { others.push(check); },
    /** Every automation the sources have. */
    items: (): { kind: WorkKind; item: AutomationItem }[] => work().flatMap((source) => source.list().map((item) => ({ kind: source.kind, item }))),
    blocked,
    /** Running it, or reading its address, is its author's, or a room's for who could take it over. It stays the
     * author's. Who only sees another's summary takes it over first (Q897); a room's is whole to who reads it. */
    mayFire(kind: AutomationKind, item: AutomationItem & { botId: string }, by: Editor | undefined): void {
      const summaryOnly = item.createdBy !== undefined && !("groupId" in item && item.groupId);
      if (by && by.person !== item.createdBy && (item.pausedReason === "awaiting-author" || summaryOnly || !mayTake(kind, item, [item.botId], by.person))) throw refusal(AUTHOR_ONLY);
      if (item.pausedReason === "awaiting-author") mayWire(kind, [item.botId], by);
    },
    /** Whether this person may take it over; one waiting for its author may be taken, though not run, by another. */
    mustTake(kind: AutomationKind, item: AutomationItem, person: string): void {
      if (!mayTake(kind, item, [item.botId], person)) throw refusal(AUTHOR_ONLY);
    },
    /** The rules for changing an item: what comes back is assigned over it (an undefined value removes the field). It
     * throws, and nothing may change, when this editor may not. `botIds` are the bots before and after. */
    editing(kind: AutomationKind, item: AutomationItem, change: { botIds: readonly string[]; changed: boolean; enabled?: boolean }, by: Editor | undefined):
      Claimed {
      // A restore only makes items; one that reaches a change is refused.
      if (by?.restored) throw refusal(AUTHOR_ONLY);
      return { ...judged(kind, item, change, by), ...marking(item, change.changed, by) };
    },
    /** Assigns what `editing` answered over the item, and reports a change of author. */
    claim(kind: AutomationKind, item: AutomationItem, { returned, ...fields }: Claimed): void {
      const before = item.createdBy;
      if (returned) checkSoon();
      Object.assign(item, fields);
      if (!item.createdBy) delete item.createdBy;
      if (!item.pausedReason) delete item.pausedReason;
      if (!item.continuation) delete item.continuation;
      if (!item.unconfirmed) delete item.unconfirmed;
      if (item.createdBy === before) return;
      // A takeover, or an author lost: what the former one authorised goes with them.
      if (before) tellRemoved(item.id);
      const change = { ...about(kind, item, item.pausedReason), ...(before ? { previous: before } : {}) };
      if (item.createdBy) report?.({ type: "taken", by: item.createdBy, items: [change], ...(returned ? { returned } : {}) });
      else report?.({ type: "paused", items: [change] });
    },
    /** Brings one item up to date right before it fires, and says why it may not. */
    check(kind: AutomationKind, id: string): AutomationPause | undefined {
      const source = sources.find((one) => one.kind === kind);
      const item = source?.list().find((one) => one.id === id);
      if (!source || !item) return undefined;
      const paused: Change[] = [];
      settle(source, item, paused);
      tell(paused);
      return blocked(kind, item);
    },
    mayWire,
    /** The authority fields a new item starts with. A bot's turn makes one only for a person who may. */
    born(kind: AutomationKind, by: Editor | undefined): { createdBy?: string; enabled?: false; pausedReason?: AutomationPause; continuation?: true; unconfirmed?: true } {
      if (by?.viaBot && !holds(by.person, kind)) throw refusal(`Whoever asked for this needs the ${AREA[kind]} permission.`);
      const createdBy = savedAuthor(by?.person);
      if (by?.restored && createdBy) return { createdBy, enabled: false, pausedReason: "awaiting-author", ...(by.unconfirmed ? { unconfirmed: true as const } : {}) };
      if (by?.givesBack) checkSoon();
      return { ...(createdBy ? { createdBy } : { enabled: false as const, pausedReason: "no-author" as const }), ...(by?.continuation ? { continuation: true as const } : {}), ...(by?.unconfirmed ? { unconfirmed: true as const } : {}) };
    },
    /** Heard when an automation is deleted or changes hands (the mandate, ADR 0021). */
    onRemoved(listener: (id: string) => void): void { removed.push(listener); },
    removed: tellRemoved,
    /** What kind of thing this automation is. */
    subjectOf(id: string): { kind: WorkKind; id: string } | undefined {
      const source = work().find((one) => one.list().some((item) => item.id === id));
      return source && { kind: source.kind, id };
    },
    /** The routine, webhook or app trigger with this id, as it is now. */
    item(id: string): AutomationItem | undefined {
      return sources.flatMap((source) => source.list()).find((one) => one.id === id);
    },
    /** The routine, webhook, app event or channel a run belongs to. */
    subjectOfRun(runId: string): { kind: WorkKind; id: string } | undefined {
      const run = sources.flatMap((source) => source.runs?.() ?? []).find((one) => one.id === runId);
      const source = run && work().find((one) => one.list().some((item) => item.id === run.routineId));
      return source && { kind: source.kind, id: run!.routineId };
    },
    /** Whether its words wait for its author: its turns then hold nothing administrative (host/turn-actor.ts). */
    unconfirmed: (id: string): boolean => sources.some((source) => source.list().some((item) => item.id === id && item.unconfirmed === true)),
    /** The same of a run: by the words it was given, or by its automation's now. */
    unconfirmedRun(runId: string): boolean {
      const run = sources.flatMap((source) => source.runs?.() ?? []).find((one) => one.id === runId);
      return run !== undefined && (run.unconfirmed === true || this.unconfirmed(run.routineId));
    },
    /** Whose the item behind this run is now, read when its turn begins. */
    authorOfRun(runId: string): string | undefined {
      const run = sources.flatMap((source) => source.runs?.() ?? []).find((one) => one.id === runId);
      return run && sources.flatMap((source) => source.list()).find((item) => item.id === run.routineId)?.createdBy;
    },
  };
}

/** Whether any of these fields differs between the two. */
export const differs = (before: object, after: object, keys: readonly string[]): boolean =>
  keys.some((key) => JSON.stringify((before as Record<string, unknown>)[key] || null) !== JSON.stringify((after as Record<string, unknown>)[key] || null));

export type AutomationAuthority = ReturnType<typeof createAutomationAuthority>;
