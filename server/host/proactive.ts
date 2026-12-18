// The proactive main agent, wired from ordinary routines: the checks a routine runs before any AI turn, the
// read-and-draft fence its runs work inside, the brief its results become, and the proactive bot's default "Keep an eye
// on my day" routine, created once with no button on a personal install or a personal Cloud that can reach connected
// apps, and never on a team's. The brief is there only while that routine is on.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { NeedsYouItem } from "../../shared/today.ts";
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import { accountLimit, connectorAccessDecision } from "../../shared/connector-scopes.ts";
import type { Notification } from "../../shared/notification.ts";
import type { BrokerAccess } from "../composio.ts";
import type { RequestAuth } from "../request-auth.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { AppConfig } from "../config.ts";
import { createConnectedReads, OUTLOOK_LIST_TOOL, READ_APPS, type ReadApp } from "../connected-reads.ts";
import { evaluateConnectorTools } from "../connector-verdict.ts";
import type { DecisionRow } from "../decision-log.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { createReadAndDraft, readAppOf, wrongAccountCall, type ReadAndDraftDeps } from "../read-and-draft.ts";
import type { ConnectorCall } from "../../shared/outbound.ts";
import { heldRoutineOf, routineWhereOf } from "../routine-list.ts";
import type { Routine, RoutineChecks, RoutineManager, RoutineRun } from "../routines.ts";
import type { BotRecord, Store } from "../store.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import { deciderEnabled, type Decider } from "../decider/index.ts";
import type { Extractor } from "../extractor/index.ts";
import { createBrief, type BriefDeps, type MorningDeps } from "./brief.ts";
import { WATCH_EVERY_MINUTES, WATCH_INSTRUCTIONS, WATCH_NAME } from "./default-watch.ts";
import { createHelperSuggestion } from "./helper-suggestion.ts";
import { createInboxTriage } from "./inbox-triage.ts";
import { createPersonBriefs, type PeopleForBriefs } from "./person-briefs.ts";
import { mainChief, proactiveOwner } from "./proactive-owner.ts";
import { createRoutineChecks, type AccountsHere, type CheckSource } from "./routine-checks.ts";
import type { ValueKind } from "./value-ledger.ts";

export { WATCH_INSTRUCTIONS, WATCH_NAME } from "./default-watch.ts";
export const WATCH_FILE = "watch.json";
/** The engines whose every tool use outside a run's allowlist reaches DmzBot's answerer and is refused there. */
const FENCED_ENGINES = new Set(["claudeAgent"]);
const READ_SLUG: Record<ReadApp, string> = { gmail: "GMAIL_FETCH_EMAILS", outlook: OUTLOOK_LIST_TOOL, googlecalendar: "GOOGLECALENDAR_EVENTS_LIST" };
const ACTIVE = new Set(["queued", "running", "waiting"]);
const MAX_HANDED = 50;
const watchSchema = z.object({
  version: z.literal(1),
  routineId: z.string().max(512).optional(),
  /** The default routine was made here: it is never made again. */
  createdAt: z.number().finite().nonnegative().optional(),
  /** Each briefing routine, by id, and the proactive bot it was placed on: it is handed to a bot once, so one the person
   * moves off it later is left where they put it. */
  handed: z.record(z.string().max(512), z.string().max(512)).optional(),
});
type WatchRecord = Omit<z.infer<typeof watchSchema>, "version">;
const isWatch = (routine: Routine): boolean => routine.target === "bot" && routine.deliver === "brief" && Boolean(routine.checks?.length);

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;

export interface ProactiveDeps {
  store: Store;
  cfg: AppConfig;
  composio: {
    configured(cfg: AppConfig): boolean;
    connectedServices(cfg: AppConfig, as?: BrokerAccess): Promise<Record<string, { connected: boolean; pending?: boolean; accounts?: ReadonlyArray<{ id: string; status: string; alias?: string }> }>>;
    relayMcp(cfg: AppConfig, payload: never, transportSessionId?: string, beforeSend?: () => void, signal?: AbortSignal, as?: BrokerAccess): Promise<{ status: number; bytes: Uint8Array; transportSessionId?: string }>;
    connectionChanges?(): number;
    connectionStartedAt?(): number | null;
  };
  registry: { get(instanceId: string): { driverKind: string; adapter: ProviderAdapter } | null | undefined };
  dataDir: string;
  /** This computer's bots moved to My Cloud: nothing here is changed. */
  frozen?: () => boolean;
  routines(): RoutineManager | null;
  /** The model a routine's next run works on when it is not the bot's own (a continued conversation's, or the routine's own). */
  routineModel?: (routine: Routine) => ModelSelection | undefined;
  mainThread: BriefDeps["mainThread"];
  threadBusy: BriefDeps["threadBusy"];
  notify(notification: Notification | null): void;
  engineName(instanceId: string): string;
  needsYou(): NeedsYouItem[];
  hostTimeZone(): string | undefined;
  decide(row: Omit<DecisionRow, "at">): void;
  stale(event: RequestOpened): boolean;
  release(threadId: string): void;
  /** A routine the server made for the owner is the owner's, as one they made here. */
  owned(routine: Routine): void;
  /** The decision and extraction models: with them on, they sort the inbox on any engine. */
  helpers?: { decider: Pick<Decider, "choose">; extractor: Pick<Extractor, "extract"> };
  /** The owner's last nightly dream, for the brief's Ideas. */
  ideas?: BriefDeps["ideas"];
  /** What the proactive bot did, counted as it happens: emails sorted, replies drafted, meetings prepared. */
  counted?(kind: ValueKind, count: number): void;
  /** A new Cloud's first look, confined like a read-and-draft run. */
  look?: ReadAndDraftDeps["look"];
  morning?: MorningDeps;
  /** Server mode: a brief for each person, and none shared by the place. */
  people?: PeopleForBriefs;
  /** Server mode: whose own connected apps a routine reads. Absent there, routines read no one's. */
  own?: {
    /** The author, when this routine is theirs to read with (host/own-routine.ts). */
    person(routine: Routine, firedBy?: string): string | null;
    /** How a request is made as that person, while their apps serve this bot; null otherwise. */
    apps(person: string, botId: string): Installation | null;
  };
}

/** The connected apps one request is made to: the place's, or a person's own. */
type Installation = { cfg: AppConfig; as?: BrokerAccess };

export function createProactive(deps: ProactiveDeps) {
  const { store, cfg, composio } = deps;
  const readsOver = (at: () => Installation | null) => createConnectedReads({
    connected: async () => {
      const here = at();
      if (!here) return null;
      const services = await composio.connectedServices(here.cfg, here.as);
      return Object.fromEntries(READ_APPS.map((app) => [app, services[app]?.connected === true || (services[app]?.pending === true && "pending")])) as Record<ReadApp, boolean | "pending">;
    },
    // Several accounts of one app: read the newest active one, as Composio refuses a read that names none. A bot limited
    // to some accounts reads one of those, named even when it is the app's only one; with none of them active the read
    // names the first anyway, so it is refused rather than run as another account, also while the lookup fails.
    accounts: async (botId) => {
      const scopes = botId ? store.bot(botId)?.connectorScopes : undefined;
      const here = at();
      const services = here ? await composio.connectedServices(here.cfg, here.as) : {};
      return Object.fromEntries(READ_APPS.flatMap((app) => {
        const active = (services[app]?.accounts ?? []).filter((one) => /^active$/i.test(one.status)).map((one) => one.id);
        const allowed = accountLimit(scopes, app);
        if (allowed) return [[app, active.find((id) => allowed.includes(id)) ?? allowed[0]!]];
        return active.length > 1 ? [[app, active[0]!]] : [];
      }));
    },
    fallbackAccounts: (botId) => {
      const scopes = botId ? store.bot(botId)?.connectorScopes : undefined;
      return Object.fromEntries(READ_APPS.flatMap((app) => {
        const allowed = accountLimit(scopes, app);
        return allowed ? [[app, allowed[0]!]] : [];
      }));
    },
    // Asked again at every request: what was someone's to read may no longer be.
    relay: async (payload, session, signal) => {
      const here = at();
      if (!here) throw new Error("these connected apps are not read here");
      return composio.relayMcp(here.cfg, payload as never, session, undefined, signal, here.as);
    },
  });
  const place = (): Installation | null => (composio.configured(cfg) ? { cfg } : null);
  const reads = readsOver(place);

  /** Each read app's accounts here, as a routine's checks pick from them: the active ones newest first, every one, and the
   * bot's own account limit. */
  const accountsOver = (at: () => Installation | null) => async (botId: string): Promise<Partial<Record<ReadApp, AccountsHere>>> => {
    const scopes = store.bot(botId)?.connectorScopes;
    const here = at();
    const services = here ? await composio.connectedServices(here.cfg, here.as) : {};
    return Object.fromEntries(READ_APPS.map((app) => {
      const listed = services[app]?.accounts ?? [];
      const allowed = accountLimit(scopes, app);
      const aliases = Object.fromEntries(listed.flatMap((one) => (one.alias ? [[one.id, one.alias]] : [])));
      return [app, { active: listed.filter((one) => /^active$/i.test(one.status)).map((one) => one.id), listed: listed.map((one) => one.id),
        ...(allowed ? { allowed } : {}), ...(Object.keys(aliases).length ? { aliases } : {}) }];
    }));
  };

  /** The bot's own app switches and tool grants let it read this app. */
  function botAllows(botId: string, app: ReadApp): boolean {
    const bot = store.bot(botId);
    if (!bot || bot.composio === false) return false;
    const slug = READ_SLUG[app];
    // Its reads name one of its allowed accounts (accounts above), so the check names one too.
    const account = accountLimit(bot.connectorScopes, app)?.[0];
    return connectorAccessDecision(bot.connectorScopes, [{ slug, ...(account ? { account } : {}) }], [...READ_APPS]).ok && evaluateConnectorTools([slug], bot.connectorTools, [...READ_APPS]).allowed;
  }
  const mayRead = (botId: string, app: ReadApp): boolean => composio.configured(cfg) && botAllows(botId, app);
  /** Security invariant: on a server a routine reads its author's apps or nobody's, never the place's. */
  const sourceFor = (routine: Routine, firedBy?: string): CheckSource => {
    const whose = () => {
      const held = deps.routines();
      const now = held ? held.routineById(routine.id) : routine;
      return (now && deps.own?.person(now, firedBy)) ?? null;
    };
    const person = whose();
    const at = () => (person && composio.configured(cfg) && whose() === person ? deps.own!.apps(person, routine.botId) : null);
    return { owner: person, reads: readsOver(at), accounts: accountsOver(at), mayRead: (botId, app) => at() !== null && botAllows(botId, app),
      dismissedFrom: () => (person ? people?.dismissedFrom(person) ?? [] : []), ...(person ? { timeZone: () => people?.timeZone(person) } : {}) };
  };
  const fenced = (routine: Routine): boolean => {
    const bot = store.bot(routine.botId);
    const selection = bot && (deps.routineModel?.(routine) ?? bot.modelSelection);
    return Boolean(selection && FENCED_ENGINES.has(deps.registry.get(selection.instanceId)?.driverKind ?? ""));
  };
  const runs = (): RoutineRun[] => [...(deps.routines()?.listRuns() ?? [])].reverse();
  const owner = () => proactiveOwner(store);
  /** The owner's briefing routine, while it is on: pausing or deleting it switches the brief off. */
  const briefRoutine = (): Routine | undefined => {
    const bot = owner();
    return bot ? routineWhereOf(deps.routines(), (routine) => routine.botId === bot.id && routine.deliver === "brief" && routine.enabled) : undefined;
  };
  const watching = (): boolean => briefRoutine() !== undefined;

  const brief = createBrief({
    store, dataDir: deps.dataDir, watching, mainThread: deps.mainThread, threadBusy: deps.threadBusy, runs,
    needsYou: deps.needsYou, engineName: deps.engineName, hostTimeZone: deps.hostTimeZone, language: () => cfg.language,
    notify: (bot, threadId, detail) => deps.notify(briefNotification(bot, threadId, detail)),
    // The brief reads back what its routine's checks found, from the same accounts.
    session: () => {
      if (!composio.configured(cfg)) return null;
      const routine = briefRoutine();
      return reads.session(owner()?.id, routine ? checks.inUse(routine.id) : {});
    },
    address: () => checks.address(),
    failRun: (runId, why) => deps.routines()?.rejectResult(runId, why),
    keep: (key) => checks.commit(key),
    items: (key) => checks.items(key),
    ...(deps.ideas ? { ideas: deps.ideas } : {}),
    prepped: () => deps.counted?.("prepped", 1),
    ...(deps.morning ? { morning: deps.morning } : {}),
  });
  const people = deps.people && createPersonBriefs({
    ...deps.people, dataDir: deps.dataDir, store, routines: deps.routines, runs, mainThread: deps.mainThread, everyMinutes: WATCH_EVERY_MINUTES,
    ...(deps.ideas ? { ideas: deps.ideas } : {}),
    own: (routine) => {
      const source = sourceFor(routine);
      const reads = () => READ_APPS.some((app) => source.mayRead(routine.botId, app));
      return {
        // A lookup that failed is not "nothing connected": the card does not ask them to connect again.
        connected: () => source.reads.connected().then((found) => READ_APPS.some((app) => found?.[app] === true && source.mayRead(routine.botId, app)), reads),
        session: () => (reads() ? source.reads.session(routine.botId, checks.inUse(routine.id)) : null),
        address: () => checks.address(routine.id),
      };
    },
    create: (own) => createBrief({
      store, dataDir: deps.dataDir, threadBusy: deps.threadBusy, engineName: deps.engineName, hostTimeZone: deps.hostTimeZone, language: () => cfg.language,
      notify: (bot, threadId, detail) => deps.notify(briefNotification(bot, threadId, detail)),
      failRun: (runId, why) => deps.routines()?.rejectResult(runId, why),
      keep: (key) => checks.commit(key),
      items: (key) => checks.items(key),
      ...own,
    }),
  });
  const inbox = deps.helpers ? createInboxTriage({ ...deps.helpers, config: () => cfg }) : undefined;
  const suggestion = createHelperSuggestion({
    store, dataDir: deps.dataDir, owner, mainThread: deps.mainThread, threadBusy: deps.threadBusy,
    // Set up and on, or switched off on purpose: either way there is nothing to suggest.
    settled: () => deciderEnabled(cfg) || cfg.decider?.enabled === false || cfg.decider?.provider === "off",
  });
  const checks = createRoutineChecks({
    dataDir: deps.dataDir, reads, accounts: accountsOver(place), mayRead, ...(deps.people ? { sourceFor } : {}), fenced, runs, timeZone: brief.timeZone, dismissedFrom: brief.dismissedFrom,
    report: async (found) => {
      if (people && found.routine.deliver === "brief") return people.report(found);
      await brief.report(found);
      if (found.gmail) suggestion.consider({ gmailConnected: found.gmail.connected, ...(found.gmail.address ? { inbox: found.gmail.address } : {}) });
    },
    ...(inbox ? { inbox } : {}),
    ...(composio.connectionChanges ? { connectionChanges: composio.connectionChanges } : {}),
    ...(composio.connectionStartedAt ? { connectionStartedAt: composio.connectionStartedAt } : {}),
    sorted: (routineId, count) => {
      if (heldRoutineOf(deps.routines(), routineId)?.botId === owner()?.id) deps.counted?.("sorted", count);
    },
  });
  /** One brief, the main agent's: a briefing routine of any other bot finds nothing to do. */
  const readsNothing = (routine: Routine): boolean => routine.deliver === "brief" && (people ? !people.owns(routine) : routine.botId !== owner()?.id);
  const routineChecks: RoutineChecks = {
    check: (routine, context) => (readsNothing(routine) ? Promise.resolve({}) : checks.check(routine, context)),
    sleepReads: (routine) => (readsNothing(routine) ? "nothing" : checks.sleepReads(routine)),
    release: checks.release,
    settled: (run) => {
      checks.settled(run);
      if (run.deliver === "brief" && run.status === "failed") void (people ? people.failed(run.routineId) : brief.refresh());
    },
  };
  const fence = createReadAndDraft({
    runFor: (threadId) => deps.routines()?.runForThread(threadId) ?? null,
    adapter: (instanceId) => deps.registry.get(instanceId)?.adapter,
    stale: deps.stale, decide: deps.decide, release: deps.release,
    mayDraft: checks.mayDraft, drafted: checks.drafted, accountsOf: checks.accountsOf, aliasesOf: checks.aliasesOf,
    ...(deps.look ? { look: deps.look } : {}),
    wroteDrafts: (botId, count) => { if (botId === owner()?.id) deps.counted?.("drafted", count); },
  });

  const watchFile = join(deps.dataDir, WATCH_FILE);
  let record: WatchRecord | undefined;
  const watchRecord = (): WatchRecord => {
    if (!record) {
      try {
        const parsed = watchSchema.safeParse(JSON.parse(readFileSync(watchFile, "utf8")));
        record = parsed.success ? { ...parsed.data } : {};
      } catch {
        record = {};
      }
    }
    return record;
  };
  const remember = (next: WatchRecord): void => {
    record = next;
    try {
      writeFileAtomic(watchFile, `${JSON.stringify({ version: 1, ...next })}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`watch: could not save ${watchFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** The watch the main Chief holds becomes the proactive bot's, once: the same routine, so its switch, the instructions
   * the person edited, its checks' cursors and seen ids and its daily cap stay as they are. Never while one of its runs
   * is queued or working. A briefing routine newly on the bot, handed over or arrived with it, is the one: every other is
   * paused, never deleted, and the brief moves to the bot's chat. A restart between the steps finishes them. */
  function handOver(manager: RoutineManager, bot: BotRecord): void {
    const kept = watchRecord();
    const handed = { ...kept.handed };
    const watches = manager.listRoutines().filter(isWatch);
    const chief = mainChief(store);
    const before = chief && chief.id !== bot.id ? watches.filter((routine) => routine.botId === chief.id && handed[routine.id] !== bot.id) : [];
    const runs = before.length ? manager.listRuns() : [];
    if (before.some((routine) => runs.some((run) => run.routineId === routine.id && ACTIVE.has(run.status)))) return;
    const placed = watches.filter((routine) => routine.botId === bot.id && handed[routine.id] !== bot.id).sort((a, b) => a.updatedAt - b.updatedAt);
    for (const routine of before) {
      const moved = manager.update(routine.id, { botId: bot.id });
      if (moved) placed.push(moved);
    }
    const watch = placed.at(-1);
    if (!watch) return;
    for (const other of manager.listRoutines()) if (isWatch(other) && other.id !== watch.id && other.enabled) manager.update(other.id, { enabled: false });
    brief.moveTo(bot.id);
    for (const routine of placed) handed[routine.id] = bot.id;
    remember({ ...kept, handed: Object.fromEntries(Object.entries(handed).slice(-MAX_HANDED)) });
  }

  /** The proactive bot's default routine, once, when connected apps are there to read: pausing or deleting it is how it
   * is switched off, so it is never made again. Asked at start and every minute, since a Cloud's access arrives later,
   * and a DmzBot can arrive after the routine was made. */
  function ensureWatch(): Routine | null {
    const manager = deps.routines();
    const bot = owner();
    // Server mode has no shared watch: it read the place's apps into a brief of everyone's routines.
    if (people || deps.frozen?.() || !manager || !bot) return null;
    try {
      handOver(manager, bot);
    } catch (error) {
      console.warn(`watch: not handed over yet: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
    if (!composio.configured(cfg) || watchRecord().createdAt) return null;
    const existing = manager.listRoutines().find((routine) => routine.botId === bot.id && isWatch(routine));
    const routine = existing ?? manager.create({
      name: WATCH_NAME, prompt: WATCH_INSTRUCTIONS, botId: bot.id, enabled: true, timeoutMinutes: 15,
      schedule: { type: "interval", everyMinutes: WATCH_EVERY_MINUTES, anchorAt: Date.now() + WATCH_EVERY_MINUTES * 60_000 },
      checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief",
    });
    if (!existing) deps.owned(routine);
    remember({ ...watchRecord(), routineId: routine.id, createdAt: Date.now(), handed: { ...watchRecord().handed, [routine.id]: bot.id } });
    return routine;
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    checks: routineChecks, fence, brief, people,
    /** A press on a brief card: each person's own card on a server, the place's elsewhere. */
    serverPress: (...press: Parameters<typeof brief.serverPress>) => (people ?? brief).serverPress(...press),
    pressRecords: (...press: Parameters<typeof brief.pressRecords>) => (people ?? brief).pressRecords(...press),
    /** A call in a checked run's conversation to an app whose account its checks read, naming none or another: what the
     * run is told instead. Null when the call may go. */
    accountRefusal(threadId: string, calls: readonly ConnectorCall[]): string | null {
      const run = deps.routines()?.runForThread(threadId);
      if (!run?.checkKey || run.threadId !== threadId) return null;
      const accounts = checks.accountsOf(run.checkKey);
      const wrong = wrongAccountCall(calls, accounts, checks.aliasesOf(run.checkKey));
      const app = wrong ? readAppOf(wrong.slug) : undefined;
      if (!app || !accounts?.[app]) return null;
      const name = app === "gmail" ? "Gmail" : app === "outlook" ? "Outlook" : "Google Calendar";
      return `This routine reads one ${name} account. Name account id "${accounts[app]}" in the account field of every ${name} call.`;
    },
    /** The brief is on: the proactive bot's briefing routine is. */
    briefOn: watching,
    /** Only the owner dreams, and only while its brief is on: at most one model call a night, with no switch of its own. */
    dreamer: (): string | undefined => (watching() ? owner()?.id : undefined),
    /** Not now on the add-a-key suggestion; the inbox connected now is remembered with it. */
    suggestionNotNow: (threadId: string, messageId: string, auth: RequestAuth) => {
      const address = checks.address();
      return suggestion.notNow(threadId, messageId, auth, address ? [address] : []);
    },
    ensureWatch,
    /** A routine run's turn ended: a briefing run's answer becomes the brief's rows. */
    runSettled: (run: RoutineRun, turnId: string | undefined): void => void (people ?? brief).consume(run, turnId).catch((error: unknown) => console.warn("brief: a run's answer was not kept", error)),
    start(): void {
      if (timer) return;
      timer = setInterval(() => {
        brief.tick();
        people?.tick();
        try { ensureWatch(); } catch (error) { console.warn("watch: not made yet", error); }
      }, 60_000);
      timer.unref?.();
    },
    stop(): void {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

function briefNotification(bot: BotRecord, threadId: string, detail: string): Notification | null {
  if (bot.notifications === false) return null;
  return { kind: "brief", botId: bot.id, botName: bot.name, threadId, title: bot.name, body: detail.slice(0, 200), ...(bot.avatarUrl ? { avatarUrl: bot.avatarUrl } : {}) };
}

export type Proactive = ReturnType<typeof createProactive>;
