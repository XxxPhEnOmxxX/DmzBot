import { failedTurnTool } from "../../shared/failed-turn.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { serverOwnerPerson } from "./proactive-owner.ts";
import { admit } from "../admission.ts";
import { teamPowers } from "../team-powers.ts";
import { engineMemory, memoryStopped } from "../engine-memory.ts";
import { outOfProcesses } from "../process-shortage.ts";
import {
  AUTO_RETRY_LEAD, IncidentTurnBudget, INCIDENTS_THREAD_TITLE, OLD_INCIDENTS_THREAD_TITLE, IncidentLedger, incidentChip, incidentContext, incidentText, RETRY_BLOCKED, RETRY_LEAD,
  type Incident, type IncidentKind, type IncidentRetry,
} from "../incidents.ts";
import { coordinatorsOf, holdsTeamTools } from "../unit-lead.ts";
import { buildNotification, type Notification } from "../notify.ts";
import { quoteInNote, type WorkOrigin } from "../peer-provenance.ts";
import { peerName } from "../peer-roster.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine } from "../server-lines.ts";
import { classifyRoutineFailure, refusedRun, retriesTeammateThread, type RoutineFailureFacts } from "../routine-recovery.ts";
import { nothingRan, outwardActions } from "../turn-outcome.ts";
import { queueSteeredMessage } from "../steer-queue.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import type { Coordinator, CoordinateBotsCall } from "../coordinator.ts";
import type { PeerDeliveryReceipt } from "../peer-delivery.ts";

type PeerAsk = NonNullable<Message["peerAsk"]>;

export interface TeamNoticeDeps {
  store: Pick<Store, "bots" | "bot" | "tasks" | "taskByThread" | "groupByThread" | "createTask" | "appendMessage" | "messagesFor" | "activePath"> & Partial<Pick<Store, "patchMessage">>;
  assignerOf(threadId: string): unknown;
  /** Who asked, with reply resume, for this thread's newest assignment, and whether it was a question, when it failed (`failedRequester`). */
  failedRequester?(threadId: string): FailedRequest | undefined;
  notify(notification: Notification | null): void;
  threadBusy(botId: string, threadId: string): boolean;
  botAtThreadCapacity(botId: string): boolean;
  groupTurnActive(botId: string): boolean;
  startTurn(botId: string, text: string, opts: { threadId: string; unattended?: boolean; peerAsk: PeerAsk; origin?: WorkOrigin }): Promise<unknown>;
  /** The thread's last run has ended but is still shutting down. */
  threadSettling?(threadId: string): boolean;
  /** The thread waits for a free slot and starts on its own. */
  threadQueued?(botId: string, threadId: string): boolean;
  /** Work the thread handed on is still to come back to it, and starts it again by itself. */
  comesBack?(threadId: string): boolean;
  /** The work the thread's runs sent on since then for good, as short labels (host/sent-onward.ts). */
  sentOnward?(threadId: string, since: number): string[];
  /** Runs DmzBot's automatic retry after the failed turn's own handling is done; the host's next tick by default. */
  schedule?(run: () => void): void;
  /** Starts this thread's request again where it stopped: a continuation of the request the harness recorded, never a line
   * of the person's. Absent: a run stopped for memory with no lead to retry it is only reported. */
  continueRequest?(botId: string, threadId: string, text: string): Promise<unknown>;
  /** A self-hosted server where turns wait for room: a run stopped for memory there is the server's shortage, as a start
   * it had no room for is, and no lead is asked about it. */
  selfHosted?(): boolean;
  /** Runs a retry after a run stopped for memory, MEMORY_RETRY_MS later by default, so the machine settles first. */
  later?(run: () => void, ms: number): void;
  /** Security invariant: a read-and-draft run's prompt and reply carry mail and invite text, so its failures and
   * questions never reach a lead as a notice. */
  quietThread?(botId: string, threadId: string): boolean;
  /** A person's private chat on a Team Cloud: its notices go to that person, never into a lead's thread the team reads. */
  privateThread?(threadId: string): boolean;
  /** Security invariant: a confined conversation's words never start a lead's turn at its own level, so its notices go to a person. */
  confined?(threadId: string): boolean;
  /** The language a line about this conversation is written in for its person (server/server-lines.ts). */
  threadLanguage?(threadId: string): string | undefined;
  /** The incident turns a lead may start in an hour, across threads (DMZ_INCIDENT_TURNS_PER_HOUR by default). */
  incidentTurnsPerHour?(): number;
  now?(): number;
  /** A Team Cloud: a notice reaches a lead only when the conversation's asks are its person's (a member's private chat
   * is theirs alone), into a notices chat of that person's own. */
  routing?: {
    askedPerson(botId: string, threadId: string): string | null;
    personOf(lead: BotRecord): string | null;
    startedBy(threadId: string): string | undefined;
    open(threadId: string, person: string): void;
    /** Server mode: whether this person reads the conversation. A notice names the room and quotes the chat, so it never goes to someone who cannot read it. */
    reads?(person: string, threadId: string): boolean;
    /** Server mode: whether the conversation is this person's private one. */
    privateOf?(person: string, threadId: string): boolean;
  };
  /** Server mode: whom this conversation's latest turn acted for. */
  lastActorOf?(threadId: string): string | null;
}

/** How long a run stopped for memory waits before it starts again; the memory gate then holds it until there is room. */
export const MEMORY_RETRY_MS = 30_000;
/** The chats a lead's line for the problems it was not started for names; its count covers the rest. */
export const FOLDED_LISTED = 5;
export const MEMORY_RETRY_TEXT = "[DmzBot started this again by itself, once: the last run was stopped to free memory on this Cloud. "
  + "Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]";

export const SERVER_MEMORY_RETRY_TEXT = "[DmzBot started this again by itself, once: the last run was stopped to free memory on this server. "
  + "Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]";

/** A run the server had no room to start is the server's shortage: it starts again by itself, and no AI is asked about it. */
export const ROOM_RETRY_TEXT = "[DmzBot started this again by itself, once: the last run could not start because this server had no room for another program. "
  + "Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]";

/** The bot that asked, with reply resume, for this thread's newest assignment, and whether it asked a question (consult). */
export interface FailedRequest { botId: string; consult: boolean }

/** Who asked for the work this thread's newest assignment was, when that assignment failed. */
export function failedRequester(coordinator: Pick<Coordinator, "inThread" | "node">, threadId: string): FailedRequest | undefined {
  const last = coordinator.inThread(threadId).at(-1);
  const botId = last?.status === "failed" && last.reply === "resume" && last.parentId ? coordinator.node(last.parentId)?.botId : undefined;
  return last && botId ? { botId, consult: last.mode === "consult" } : undefined;
}

/** What retry_thread tells the lead: a retry of its own failed request comes back to it; any other result stays there. */
export function retriedMessage(botName: string, title: string, how: "request" | "turn"): string {
  return how === "request"
    ? `${botName}'s thread #${title} is running again as a new request from you: its result comes back to this conversation and resumes you.`
    : `${botName}'s thread #${title} is running again. Its result stays in that thread; you are not woken for it — check later with list_threads or session_search if you need to.`;
}

/** The turn a lead calls retry_thread from, as the server knows it. `outside`: an outside event drives it. */
export interface RetryingTurn { threadId: string; actor?: string; messageId?: string; outside?: boolean }

export function createTeamNotices(deps: TeamNoticeDeps) {
  const { store } = deps;
  const incidentLedger = new IncidentLedger();
  const incidentBudget = new IncidentTurnBudget({ now: deps.now, limit: deps.incidentTurnsPerHour });
  /** Each lead's line that counts the problems it was not started for, while its hour's share is spent. */
  const folded = new Map<string, { threadId: string; messageId: string; count: number; until: number; chats: Array<{ botId: string; threadId: string; title: string; name: string }> }>();
  const schedule = deps.schedule ?? ((run: () => void) => { setTimeout(run, 0).unref?.(); });
  const later = deps.later ?? ((run: () => void, ms: number) => { setTimeout(run, ms).unref?.(); });
  /** Each thread's last request a run stopped for memory was started again for: once a request. */
  const roomRetries = new Map<string, string>();
  /** Each private chat's last failure a lead woken by its notice may run again for who asked: once, while nobody has
   * written there since. In memory: after a restart that retry acts for nobody. */
  const failures = new Map<string, { origin: WorkOrigin & { person?: string }; line: string | undefined }>();
  const lastUserLine = (threadId: string) => store.activePath(threadId).findLast((line) => line.role === "user")?.id;

  /** Security invariant: a retry a lead asks for acts for a person only when they asked for the failed turn, the chat is
   * private to them, and the lead's turn either acts for them or is the server's own notice about that chat, alone in
   * their notices chat. Who the person is comes from the server's records, never from the lead's or any text. */
  function retriesFor(from: RetryingTurn, threadId: string): { origin: WorkOrigin; woken: boolean } | null {
    const routing = deps.routing;
    if (!routing?.privateOf || from.outside || store.groupByThread(threadId)) return null;
    const lines = store.messagesFor(from.threadId), opening = lines.find((line) => line.id === from.messageId);
    if (opening?.peerAsk?.incident) {
      const failed = failures.get(threadId), person = failed?.origin.person;
      if (opening.peerAsk.incident.threadId !== threadId || lines.findLast((line) => line.role === "user") !== opening) return null;
      if (!failed || !person || routing.startedBy(from.threadId) !== person || !routing.privateOf(person, threadId) || lastUserLine(threadId) !== failed.line) return null;
      failures.delete(threadId);
      return { origin: failed.origin, woken: true };
    }
    const person = from.actor;
    if (!person || !routing.privateOf(person, threadId) || deps.lastActorOf?.(threadId) !== person) return null;
    const request = store.activePath(threadId).findLast((line) => line.role === "user" && !line.peerAsk)?.text ?? "";
    return { origin: { kind: "user", request, person }, woken: false };
  }

  /** A run stopped for memory that no lead retries starts once more by itself; the person hears only if that one fails too,
   * or can't start. Never a run whose thread someone wrote in since, or that is running or queued again. */
  function retryForRoom(bot: BotRecord, threadId: string, report: (retry?: IncidentRetry) => void, text = MEMORY_RETRY_TEXT): boolean {
    const continueRequest = deps.continueRequest;
    if (!continueRequest) return false;
    const asked = store.activePath(threadId).findLast((line) => line.role === "user")?.id ?? "";
    if (roomRetries.get(threadId) === asked) { report({ retried: true }); return true; }
    roomRetries.set(threadId, asked);
    if (roomRetries.size > 500) roomRetries.delete(roomRetries.keys().next().value!);
    const failedAt = Date.now();
    later(() => {
      if (!store.bot(bot.id) || !store.taskByThread(bot.id, threadId)) return;
      if (store.activePath(threadId).some((line) => line.role === "user" && line.at > failedAt)) return;
      if (deps.threadBusy(bot.id, threadId) || deps.threadQueued?.(bot.id, threadId) || deps.comesBack?.(threadId)) return;
      continueRequest(bot.id, threadId, text)
        .catch((error) => report({ notRetried: `its retry could not start (${error instanceof Error ? error.message : String(error)})` }));
    }, MEMORY_RETRY_MS);
    return true;
  }

  /** Why a teammate's stopped thread cannot be retried now, in words a lead can act on, or null. */
  function retryRefusal(botId: string, threadId: string): string | null {
    const blocked = deps.threadBusy(botId, threadId) ? (deps.threadSettling?.(threadId) ? "settling" : "running")
      : deps.threadQueued?.(botId, threadId) ? "queued" : deps.comesBack?.(threadId) ? "waiting" : null;
    if (blocked) return RETRY_BLOCKED[blocked];
    // A thread that finished a run since it was last reported has nothing to resume: resuming would redo finished work.
    const reportedAt = incidentLedger.lastAt(threadId);
    if (reportedAt !== undefined && store.activePath(threadId).some((line) => line.turnSucceeded === true && line.at > reportedAt)) {
      return "that thread has finished a run since it was reported — there is nothing to retry; read what it did before deciding anything else";
    }
    return null;
  }

  /** The one way a teammate's stopped thread runs again: a lead's retry_thread and DmzBot's automatic retry both
   * start it here, after the same refusal checks. Throws the refusal, or why the start failed. A lead's retry of an idle
   * thread whose bot is busy elsewhere (at its turn limit, or in a room's turn) waits in that thread's queue instead, and
   * the queue starts it when the bot frees up. A thread that still runs, shuts down or already waits is refused as before. */
  async function retryThread(input: { lead: BotRecord; bot: BotRecord; threadId: string; unattended: boolean; note?: string; automatic?: true;
    /** The turn that asked, for a lead's own retry_thread: decides whom the retry acts for. */
    from?: RetryingTurn;
    /** The retrying turn's own origin, when an outside event drove it: the retry is its work too. */
    origin?: WorkOrigin;
    /** The retrying lead's own coordinate_bots, from its current turn; left out from a room, where it would address the room, not this thread. */
    coordinateBots?: (call: CoordinateBotsCall) => Promise<{ status: number; body: Record<string, unknown> }> }): Promise<"request" | "turn" | "queued"> {
    const refused = retryRefusal(input.bot.id, input.threadId);
    if (refused) throw new Error(refused);
    const acts = input.from && deps.routing ? retriesFor(input.from, input.threadId) : null;
    const origin = acts?.origin ?? input.origin;
    // Security: a lead woken by the notice read the failure's words, so none of its own go with the person's accounts.
    const own = acts?.woken ? undefined : input.coordinateBots, note = acts?.woken ? undefined : input.note;
    // The lead's own request failed here: it asks again from its current turn, so the result wakes it as the first would have.
    const failed = input.automatic || !own ? undefined : deps.failedRequester?.(input.threadId);
    if (own && failed?.botId === input.lead.id) {
      const said = note ? ` Note: ${quoteInNote(note, 300)}` : "";
      // A question stays a question: asked again, the teammate still acts on nothing.
      const sent = await own({ botIds: [input.bot.id], thread: input.threadId, reply: "resume", consult: failed.consult, rework: false,
        message: `Your last run in this thread stopped before it finished my request, so I am asking again.${said} Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.` });
      const receipt = (sent.body.receipts as PeerDeliveryReceipt[] | undefined)?.[0];
      if (sent.status !== 200 || !receipt || receipt.outcome === "failed") throw new Error(String(receipt?.detail ?? sent.body.error ?? "Not delivered."));
      return "request";
    }
    const leadName = peerName(input.lead.name);
    const lead = input.automatic
      ? `${AUTO_RETRY_LEAD}, once, before telling anyone that this thread's last run failed.`
      : `${RETRY_LEAD}${leadName}, your coordinator, after this thread's last run stopped.${note ? ` Note from ${leadName}: ${quoteInNote(note, 300)}` : ""}`;
    const text = `${lead} Continue the request above from where it stopped and finish it. If the same problem comes back, say exactly what is blocking and stop.]`;
    const peerAsk = { botId: input.lead.id, name: input.lead.name, ...(input.unattended ? { unattended: true } : {}) };
    const atCapacity = !input.automatic && deps.botAtThreadCapacity(input.bot.id);
    if (atCapacity || (!input.automatic && deps.groupTurnActive(input.bot.id))) {
      queueSteeredMessage(input.bot.id, input.threadId, text, { reason: atCapacity ? "capacity" : "group-turn", unattended: input.unattended, peerAsk, ...(origin ? { origin } : {}) });
      return "queued";
    }
    await deps.startTurn(input.bot.id, text, { threadId: input.threadId, unattended: input.unattended, peerAsk, ...(origin ? { origin } : {}) });
    return "turn";
  }

  /** A notice about this thread may go to `chief`: its asks are the lead's person's, never another person's private chat. */
  function reachesLead(lead: BotRecord, bot: BotRecord, threadId: string): boolean {
    const routing = deps.routing;
    if (deps.confined?.(threadId)) return false;
    if (!routing) return deps.privateThread?.(threadId) !== true;
    const person = routing.personOf(lead), asked = routing.askedPerson(bot.id, threadId);
    // The server owner's DmzBot also hears what is no one's, never what it cannot read.
    const theirs = asked === person || (asked === null && isServerOwners(lead));
    return theirs && (!routing.reads || (person !== null && routing.reads(person, threadId)));
  }

  const isServerOwners = (one: BotRecord): boolean => Boolean(one.defaultBot?.person) && one.defaultBot!.person === serverOwnerPerson();

  /** Who hears a failure with no person and nobody over the bot: the place's own DmzBot, else the server owner's, never
   * another person's (Q913). */
  function lastListener(bot: BotRecord, requester: string | undefined): BotRecord | null {
    if (teamPowers(bot) || bot.defaultBot || requester !== undefined || botOwner(bot)) return null;
    const others = deps.store.bots.filter((one) => one.id !== bot.id && !one.hidden && one.defaultBot);
    return others.find((one) => !one.defaultBot!.person) ?? others.find(isServerOwners) ?? null;
  }

  function incidentRefused(lead: BotRecord, incidentsThreadId: string, asks: ReadonlyArray<Message["peerAsk"]>, why: string): void {
    const refused = `the problem report could not reach ${lead.name} — ${why}`;
    store.appendMessage(incidentsThreadId, { role: "bot", kind: "activity", tool: failedTurnTool(refused) });
    const lines = store.messagesFor(incidentsThreadId);
    for (const ask of asks) {
      if (!ask?.incident || ask.incident.notified) continue;
      const bot = store.bot(ask.botId);
      if (!bot) continue;
      const { threadId } = ask.incident;
      const chip = lines.findLast(line => line.kind === "activity" && line.tool?.ok === false && line.threadRef?.threadId === threadId)?.tool?.name;
      const group = store.groupByThread(threadId);
      deps.notify(buildNotification("incident", bot, threadId, chip ?? refused, {
        avatarUrl: bot.avatarUrl,
        ...(group ? { group: { id: group.id, name: group.name } } : {}),
      }));
    }
  }

  /** Past its hour's share a lead is not started again: the problems are counted on one line in its notices chat, which
   * lists the chats they came from (the first FOLDED_LISTED) and links the newest. */
  function fold(lead: BotRecord, threadId: string, until: number, from: { botId: string; threadId: string; title: string; name: string }): void {
    const open = folded.get(lead.id), now = deps.now?.() ?? Date.now();
    const same = open && open.threadId === threadId && open.until > now ? open : null;
    const count = (same?.count ?? 0) + 1;
    const chats = same?.chats.some((chat) => chat.threadId === from.threadId) ? same.chats : [...(same?.chats ?? []), from];
    const list = chats.slice(0, FOLDED_LISTED).map((chat) => chat.name).join("; ");
    const name = serverLine(deps.threadLanguage?.(threadId), "server.incidents.folded", { count, lead: lead.name, list });
    const threadRef = { botId: from.botId, threadId: from.threadId, title: from.title };
    const line = same && store.patchMessage?.(threadId, same.messageId, { tool: { name, ok: false }, threadRef })
      || store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name, ok: false }, threadRef });
    folded.set(lead.id, { threadId, messageId: line.id, count, chats, until: Math.max(until, same?.until ?? 0) });
  }

  function deliver(input: {
    lead: BotRecord | null; title: string; bot: BotRecord; threadId: string; chip: string; text: string; alreadyNotified: boolean;
  }): "chief" | "person" {
    const { lead, bot, threadId } = input;
    const task = store.taskByThread(bot.id, threadId);
    const group = store.groupByThread(threadId);
    const tellThePerson = () => {
      if (!input.alreadyNotified) {
        deps.notify(buildNotification("incident", bot, threadId, input.chip, {
          avatarUrl: bot.avatarUrl,
          ...(group ? { group: { id: group.id, name: group.name } } : {}),
        }));
      }
      return "person" as const;
    };
    const routing = deps.routing;
    const person = lead && routing ? routing.personOf(lead) : null;
    if (!lead || !reachesLead(lead, bot, threadId)) return tellThePerson();
    const notices = store.tasks(lead.id).find((candidate) => (candidate.title === input.title || (input.title === INCIDENTS_THREAD_TITLE && candidate.title === OLD_INCIDENTS_THREAD_TITLE)) && !candidate.archivedAt &&
        (!routing || routing.startedBy(candidate.threadId) === (person ?? undefined)))
      ?? store.createTask(lead.id, input.title, false, undefined, { botId: lead.id, name: lead.name, at: Date.now() }, undefined, undefined, undefined,
        routing && person ? (created) => routing.open(created.threadId, person) : undefined);
    if (!notices || notices.threadId === threadId) return tellThePerson();
    if (routing && person && routing.startedBy(notices.threadId) === undefined) routing.open(notices.threadId, person);
    const spent = incidentBudget.take(lead.id);
    if (spent) {
      const title = task?.title ?? (group ? group.name : `${bot.name}'s conversation`);
      fold(lead, notices.threadId, spent.until, { botId: bot.id, threadId, title, name: `${bot.name} · ${title}` });
      tellThePerson();
      return "chief";
    }
    store.appendMessage(notices.threadId, {
      role: "bot",
      kind: "activity",
      tool: { name: input.chip, ok: false },
      threadRef: { botId: bot.id, threadId, title: task?.title ?? (group ? group.name : `${bot.name}'s conversation`) },
    });
    const peerAsk = { botId: bot.id, name: bot.name, unattended: true,
      incident: { threadId, ...(input.alreadyNotified ? { notified: true } : {}) } };
    const decision = admit("incident", {}, {
      threadBusy: deps.threadBusy(lead.id, notices.threadId),
      atCapacity: deps.botAtThreadCapacity(lead.id),
      groupTurn: deps.groupTurnActive(lead.id),
    });
    if (decision.action === "queue") {
      try { queueSteeredMessage(lead.id, notices.threadId, input.text, { reason: decision.reason, unattended: true, peerAsk }); }
      catch (error) { incidentRefused(lead, notices.threadId, [peerAsk], error instanceof Error ? error.message : String(error)); }
      return "chief";
    }
    void deps.startTurn(lead.id, input.text, { threadId: notices.threadId, unattended: true, peerAsk }).catch((error) => {
      incidentRefused(lead, notices.threadId, [peerAsk], error instanceof Error ? error.message : String(error));
    });
    return "chief";
  }

  /** Server mode: with no coordinator over it, a person's DmzBot looks after their bots' failures, and only
   * those of their private chats that nobody else asked for. Never of itself, and it gains no other power of a lead.
   * Security invariant: nothing from a room or from anyone else's chat reaches it. */
  function ownDmzBot(bot: BotRecord, threadId: string, requester: string | undefined): BotRecord | null {
    const routing = deps.routing, owner = routing?.personOf(bot);
    if (!owner || store.groupByThread(threadId) || !routing!.privateOf?.(owner, threadId)) return null;
    if (requester !== undefined && requester !== owner) return null;
    return store.bots.find((one) => one.id !== bot.id && !one.hidden && one.defaultBot?.person && routing!.personOf(one) === owner) ?? null;
  }

  /** A person's DmzBot spends no turn when the screen already says what happened and what to do (a limit, credits, a
   * sign-in, a setup, a refusal, a run that never started), nor on a turn that had already done or said something:
   * running it again could double it (decisions.md#dmzbot-contido). */
  function screenTells(input: { kind: IncidentKind; detail: string; failure?: string; facts?: RoutineFailureFacts }, threadId: string): boolean {
    const failure = input.failure ?? input.detail;
    if (input.kind === "could-not-start" || refusedRun(failure, input.facts) || classifyRoutineFailure(failure, input.facts).kind === "owner") return true;
    const path = store.activePath(threadId), asked = path.findLastIndex((line) => line.role === "user");
    return !nothingRan(path.slice(asked + 1), 0, undefined, input.detail);
  }

  /** Whoever asked for work on someone else's bot hears it failed, too. Security invariant: the copy says only where,
   * never the failure's own words (they can name the owner's provider account or quote the conversation), and goes only
   * to someone who reads that conversation and does not already get the notice. */
  function tellAsker(person: string, bot: BotRecord, incident: Incident): void {
    const { threadId } = incident, routing = deps.routing;
    if (!routing?.reads || person === routing.askedPerson(bot.id, threadId) || !routing.reads(person, threadId)) return;
    const group = store.groupByThread(threadId);
    const notification = buildNotification("incident", bot, threadId, incidentChip({ ...incident, detail: "" }, deps.threadLanguage?.(threadId)), {
      avatarUrl: bot.avatarUrl,
      ...(group ? { group: { id: group.id, name: group.name } } : {}),
    });
    if (notification) deps.notify({ ...notification, forPerson: person });
  }

  /** A failed teammate run gets one retry from DmzBot before its lead hears; the lead then hears how that retry ended.
   * Never retried: a stall the turn watchdog stopped (kind "stalled"), a stop, a refusal or a cap (retriesTeammateThread,
   * from the failure's words and `facts`), a run that answered a retry, and a thread whose asks are not the lead's person's.
   * Security invariant: a teammate's run that already acted outward is never started again by itself, so nothing is done twice. */
  /** `notified`: the person already heard of it another way (a usage limit's own notice), so only the lead is told. */
  /** `failure`: the failure's own words when `detail` adds a name to them; only those are read for the kind of failure. */
  /** `askedBy`: in server mode, who asked for the turn that failed. */
  /** `requester`: the failed request's own origin, naming its person when the server knows it. */
  function reportIncident(input: { kind: IncidentKind; bot: BotRecord; threadId: string; detail: string; failure?: string; facts?: RoutineFailureFacts; notified?: boolean; askedBy?: string | null; requester?: WorkOrigin }): void {
    const { bot, threadId } = input;
    if (deps.quietThread?.(bot.id, threadId)) return;
    const task = store.taskByThread(bot.id, threadId);
    if (deps.assignerOf(threadId)) return;
    const group = store.groupByThread(threadId);
    const incident: Incident = {
      kind: input.kind,
      bot,
      threadId,
      title: task?.title ?? null,
      room: group?.name ?? null,
      detail: redactSecretsInText(input.detail),
      failure: { text: input.failure ?? input.detail, stopReason: input.facts?.stopReason },
      ...incidentContext(deps.store.messagesFor(threadId)),
    };
    const count = incidentLedger.note(threadId);
    if (count.muted) return;
    if (input.askedBy) tellAsker(input.askedBy, bot, incident);
    const requester = input.requester?.kind === "user" ? input.requester.person : undefined;
    // The coordinator nearest the bot that may hear this conversation (ADR 0033); never of a DmzBot, nor of itself.
    const ownLead = coordinatorsOf(store.bots, bot).find((one) => reachesLead(one, bot, threadId)) ?? null;
    const found = ownLead ? null : ownDmzBot(bot, threadId, requester);
    const standIn = found && screenTells(input, threadId) ? null : found;
    const heard = ownLead || found ? null : lastListener(bot, requester);
    // A person's DmzBot, the owner's included, spends no turn on what the screen already says.
    const keeper = heard?.defaultBot?.person && screenTells(input, threadId) ? null : heard;
    // The owner's DmzBot manages no bot that is not theirs, so it is told of no retry_thread; the automatic one stands.
    const lead = ownLead ?? standIn ?? keeper, informOnly = Boolean(lead && (!holdsTeamTools(lead) || (keeper && isServerOwners(keeper))));
    const report = (retry?: IncidentRetry): void => void deliver({
      lead, title: INCIDENTS_THREAD_TITLE, bot, threadId,
      chip: incidentChip(incident, deps.threadLanguage?.(threadId)), text: incidentText(incident, count, retry, informOnly),
      alreadyNotified: input.notified === true || input.kind === "could-not-start" || input.kind === "routine-failed",
    });
    const leadRetries = Boolean(lead && !group && reachesLead(lead, bot, threadId));
    // A line steered into the running turn is part of it, not a new request.
    const path = store.activePath(threadId);
    const asked = path.findLastIndex((line) => line.role === "user" && !line.steered);
    const onward = deps.sentOnward?.(threadId, path[asked]?.at ?? 0) ?? [], acted = [...outwardActions(path.slice(asked + 1)), ...onward];
    // What a lead's retry may take up again as who asked: only what the automatic one would, and never a lead's own retry.
    const answered = store.activePath(threadId).findLast((line) => line.role === "user")?.text ?? "";
    if (requester && leadRetries && input.kind === "failed" && count.mayRetry && !(answered.startsWith(RETRY_LEAD) && !answered.startsWith(AUTO_RETRY_LEAD)) && !acted.length && retriesTeammateThread(input.detail, input.facts)) {
      failures.set(threadId, { origin: input.requester!, line: lastUserLine(threadId) });
    } else failures.delete(threadId);
    // Before any lead hears: a lead's turn about it would be a paid one, started on the same full server.
    const noRoom = outOfProcesses(input.detail), stoppedHere = !noRoom && memoryStopped(input.detail) && (deps.selfHosted ?? (() => engineMemory.selfHosted()))();
    if (noRoom || stoppedHere) {
      const person = (retry?: IncidentRetry): void => void deliver({ lead: null, title: INCIDENTS_THREAD_TITLE, bot, threadId, chip: incidentChip(incident, deps.threadLanguage?.(threadId)),
        text: incidentText(incident, count, retry), alreadyNotified: input.notified === true || input.kind === "could-not-start" || input.kind === "routine-failed" });
      if (group || input.kind === "routine-failed" || (leadRetries && acted.length > 0) || onward.length > 0 || !retryForRoom(bot, threadId, person, noRoom ? ROOM_RETRY_TEXT : SERVER_MEMORY_RETRY_TEXT)) person();
      return;
    }
    if (input.kind === "failed" && !group && !leadRetries && !onward.length && memoryStopped(input.detail) && retryForRoom(bot, threadId, report)) return;
    if (!lead || !leadRetries) return report();
    // The request goes on by itself: started again, it would hand the same work on twice and be answered twice (2026-12-29-07).
    if (input.kind === "failed" && retriesTeammateThread(input.detail, input.facts) && deps.comesBack?.(threadId)) return;
    if (answered.startsWith(AUTO_RETRY_LEAD)) return report({ retried: true });
    if (input.kind !== "failed" || answered.startsWith(RETRY_LEAD) || !count.mayRetry || !retriesTeammateThread(input.detail, input.facts)) return report();
    if (acted.length) return report({ notRetried: `its run had already acted outward (${acted.slice(0, 4).join(", ")})` });
    // The retry acts for who asked, when the server knows who. A person's DmzBot retries only then.
    if (standIn && !requester) return report();
    const failedAt = Date.now();
    schedule(() => {
      if (!store.bot(bot.id) || !store.taskByThread(bot.id, threadId)) return;
      if (store.activePath(threadId).some((line) => line.role === "user" && line.at > failedAt)) return report({ notRetried: "someone wrote in that thread since" });
      retryThread({ lead, bot, threadId, unattended: true, automatic: true, ...(requester ? { origin: input.requester } : {}) })
        .catch((error) => report({ notRetried: `its retry could not start (${error instanceof Error ? error.message : String(error)})` }));
    });
  }

  return { reportIncident, incidentRefused, retryRefusal, retryThread };
}
