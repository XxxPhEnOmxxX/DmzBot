// The demands of this server's work (demands/lifecycle.ts): whose line each is owed in, whom it is for, and what ends or
// goes with it. Nothing is opened nor written while the single line is off.
import type { Demand, DemandActor, RootLine } from "../../shared/demands.ts";
import type { FollowUps } from "../../shared/follow-ups.ts";
import type { GroupGoalRunStatus } from "../../shared/group-goal-run.ts";
import { BOT_HELD_CODE, BOT_PAUSED_CODE } from "../../shared/bot-limit.ts";
import { BOT_MANAGERS_KEY } from "../audience.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { createDemandAuthority, type CardRules, type DemandAuthority } from "../demands/authority.ts";
import { createAutomationSource, type AutomationSourceDeps } from "../demands/automation-source.ts";
import { createDemandClock, type DemandClock, type DemandClockDeps } from "../demands/clock.ts";
import { type DemandLifecycle, type DemandLifecycleDeps, type DemandLine, openDemandLifecycle } from "../demands/lifecycle.ts";
import type { RuntimeStore } from "../runtime/store.ts";
import type { RoutineRun } from "../routines.ts";
import type { Store } from "../store.ts";
import { noteWorkWaiting } from "../waiting-order.ts";
import { createDemandRaises, type DemandRaisesDeps } from "./demand-raises.ts";
import { createDemandWakes, type DemandWakesDeps } from "./demand-wakes.ts";
import type { MandateHost } from "./mandate.ts";
import type { EventChannelThreads } from "./event-channel-thread.ts";
import type { createTurnActors } from "./turn-actor.ts";
import type { Line } from "../work-lines/lines.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface DemandsHostDeps {
  /** `features.singleLine`, as it was at the start. */
  on: boolean;
  lines: Pick<WorkLinesHost, "registry">;
  store: Pick<Store, "onChange">;
  conversationLost: DemandLifecycleDeps["conversationLost"];
  actors: Pick<ReturnType<typeof createTurnActors>, "turnActorOf" | "automationOf">;
  /** host/cloud-team-host.ts. */
  subjectOf(threadId: string): string | null;
  /** A root that only holds what a turn's credentials hand out: nobody asked for anything in it. */
  standIn(root: string): boolean;
  /** Whether the words of this session's state are being written. */
  writing(threadId: string): boolean;
  /** Whether a run of the queue goes on in this conversation, one that is ending included. */
  active(threadId: string): boolean;
  /** The run at work in this conversation, or its last one. */
  runFor?: AutomationSourceDeps["forThread"];
  workDone: EventChannelThreads["workDone"];
  /** What waking a bot takes; without it nothing is woken. */
  wakes?: Omit<DemandWakesDeps, "lines" | "demands" | "wordsFrom" | "wordsLost" | "handedByMessenger" | "automationOf"> & Pick<DemandClockDeps, "held" | "heldLine" | "busy" | "full"> & {
    handedByMessenger(run: string): boolean;
    /** What the person last wrote in this conversation came by a messenger, where one question waits at a time. */
    answersByMessenger?(thread: string): boolean;
  };
  /** How often a bot asks again, and the hours a person is not asked in (person-preferences.ts). */
  followUps?(bot: string): FollowUps | undefined;
  quietUntil?(person: string, at: number): number | null;
  /** Without it nothing goes up to a resource bot. */
  raises?: Omit<DemandRaisesDeps, "lineFor">;
  /** What a woken turn may do, and where its answers are kept; without it nothing is answered. */
  authority?: {
    mandates: Pick<MandateHost, "pendings" | "answer" | "told" | "onSettled" | "registerDemandSource">;
    automation(id: string): boolean;
    woken(thread: string, generation: string): boolean;
    where(bot: string, thread: string): CardRules;
    show(thread: string, bot: string, what: string, unknown: boolean): void;
    /** Who answers for this bot: for the group the work was for or the bot is in, or its own person. */
    answersFor(bot: string, unit: string | null): string | null;
    alone(person: string, news: { botId: string; demand: string }): void;
  };
}

/** A refusal that ends by itself, however long it takes: a pause, a conversation or a bot at work, a setting being changed. */
const WAITS: ReadonlySet<string> = new Set([BOT_HELD_CODE, BOT_PAUSED_CODE, "thread_busy", "thread_limit", "settling"]);
/** A run whose turn just ended is still active for a moment. */
const ENDING_MS = 1_000;
const PERSON = /^p_[\w-]{22}$/;
/** They look like a person's key and are nobody's, so none has a line. */
const NOBODY: ReadonlySet<string> = new Set([CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY, BOT_MANAGERS_KEY]);
const known = (person: string | null): person is string => person !== null && PERSON.test(person) && !NOBODY.has(person);

export function createDemandsHost({ on, conversationLost, lines, store, actors, subjectOf, standIn, writing, active, runFor, workDone, wakes, followUps, quietUntil, raises, authority: gate }: DemandsHostDeps) {
  let contactName: ((lineId: string) => string | null) | undefined, life: DemandLifecycle | undefined, clock: DemandClock | undefined, runs: RuntimeStore | undefined, turn: ReturnType<typeof createDemandWakes> | undefined, heard: (() => void) | undefined, giveOut: ((demand: Demand) => Promise<void>) | undefined;
  const authority: DemandAuthority | undefined = on && gate ? createDemandAuthority({
    life: () => life, rootOf: (run) => runs?.get(run)?.rootId, sourceOf: (line) => lines.registry()?.line(line)?.source || null,
    automation: gate.automation, woken: gate.woken, may: (demand) => turn?.may(demand) === true, mandates: gate.mandates,
    where: ({ botId, threadId }) => gate.where(botId, threadId), show: ({ threadId, botId }, what, unknown) => { gate.show(threadId, botId, what, unknown); },
    alone: ({ id, owner, unit }) => { const person = owner === null ? null : gate.answersFor(owner, unit); if (person !== null) gate.alone(person, { botId: owner!, demand: id }); },
  }) : undefined;
  if (authority) gate!.mandates.registerDemandSource(authority.source);

  function lineOf({ bot, thread, room, person }: { bot: string; thread: string; room?: string; person: string | null }): DemandLine | null {
    const registry = lines.registry();
    if (!registry) return null;
    const line = registry.lineOfThread(thread)
      ?? (room !== undefined ? registry.lineFor({ bot, origin: "room", source: "", ref: room }) : known(person) ? registry.lineFor({ bot, origin: "person", source: "", ref: person }) : null);
    return line && { id: line.id, label: line.label ?? "", session: line.origin !== "person" && line.origin !== "room" };
  }

  function rootLine(thread: string): RootLine | null {
    const subject = subjectOf(thread);
    if (subject === null) return null;
    const line = lines.registry()?.line(subject);
    return line ? { origin: line.origin, id: line.id } : { origin: "contact", id: null };
  }

  function passedFrom(thread: string): string | null {
    const registry = lines.registry(), line = registry?.lineOfThread(thread);
    return line ? registry!.sessionsOf(line.id).find((one) => one.thread === thread)?.from ?? null : null;
  }

  function sessionDone(thread: string, outcome: "done" | "cancelled", again = true): void {
    // A contact's is a conversation, not an event: what they write next follows from what was just said.
    if (lines.registry()?.lineOfThread(thread)?.origin === "contact") return;
    if (active(thread)) {
      // One that began meanwhile has a demand of its own, which ends the session when it closes.
      if (again) setTimeout(() => {
        try { if (life?.demands.openIn(thread).length === 0) sessionDone(thread, outcome, false); } catch (error) { console.error(`demands: session not ended (${error instanceof Error ? error.name : "error"})`); }
      }, ENDING_MS).unref?.();
      return;
    }
    workDone(thread, outcome);
  }

  const open = (runtime: RuntimeStore): DemandLifecycle => {
    const opened = openDemandLifecycle(runtime, {
      now: Date.now, lineOf, rootLine, passedFrom, sessionDone, conversationLost, ...(wakes ? { handedByMessenger: wakes.handedByMessenger } : {}), ...(runFor ? { automations: createAutomationSource({ forThread: runFor }) } : {}), changed: () => { clock?.poke(); heard?.(); }, followUps, quietUntil,
      ...(raises ? { raise: { ...createDemandRaises({ ...raises, lineFor: (bot, person) => lines.registry()?.lineFor({ bot, origin: "person", source: "", ref: person }).id ?? null }, (demand) => (life?.wordsLost(demand) === false ? life.writtenIn(demand) : [])), automationOf: (demand) => authority?.automationOf(demand) } } : {}),
      log: (line) => { console.error(`demands: ${line}`); },
      who({ id, assignee: { destination: { threadId } } }) {
        if (standIn(id)) return null;
        const person = actors.turnActorOf(threadId, id), automation = actors.automationOf(threadId, id);
        return { person: known(person) ? person : null, ...(automation === undefined ? {} : { automation }) };
      },
      words: { writing, pending: (thread) => (lines.registry()?.stateOf(thread)?.pending.length ?? 0) > 0 },
    });
    store.onChange((change) => {
      if (change.type === "thread.deleted") opened.threadGone(change.threadId);
      else if (change.type === "bot.deleted") opened.botGone(change.botId);
      else if (change.type === "message") {
        const { message } = change;
        if (message.role === "user" && message.sender?.id && !message.peerAsk && !message.relayed && message.via !== "api") opened.personWrote(change.threadId, message.sender.id);
      }
    });
    life = opened;
    runs = runtime;
    return opened;
  };

  /** From the boot's end on: before it, no turn may begin. */
  function start(): void {
    if (!life || !wakes || clock) return;
    const { demands, free, why, halt, wakeFailed, nextAsk, postpone, toldFromAbove, wordsFrom, wordsLost } = life, wake = createDemandWakes({
      ...wakes, lines, demands: () => demands, wordsFrom, wordsLost, handedByMessenger: (demand) => demand.run?.unconfirmed === true || demands.runsOf(demand.id).some((run) => wakes.handedByMessenger(run)),
      automationOf: (demand) => authority?.automationOf(demand),
    });
    turn = wake;
    clock = createDemandClock({
      demands, free, why, nextAsk, postpone, told: toldFromAbove, stop: halt,
      oneAtATime: ({ id }) => { const thread = demands.threadsOf(id)[0]; return thread !== undefined && wakes.answersByMessenger?.(thread) === true; },
      unassigned: async (demand) => { await giveOut?.(demand); }, failed: wakeFailed, now: Date.now, held: wakes.held, heldLine: wakes.heldLine, busy: wakes.busy, full: wakes.full,
      may: wake.may, place: wake.place, start: wake.start, ...(authority ? { answers: authority.answers, heard: authority.heard } : {}), waiting: ({ id, line }, { thread }) => { noteWorkWaiting(id, { thread, line }); },
      waits: (error) => WAITS.has(String((error as { code?: unknown } | null)?.code)), log: (line) => { console.error(`demands: ${line}`); },
    });
  }

  return {
    start,
    stop(): void { clock?.stop(); },
    /** For the coordinator, which has the store they are kept in. */
    ...(on ? { open } : {}),
    wordsWritten: (threadId: string): void => { life?.wordsWritten(threadId); },
    goalEnded: (threadId: string, runId: string, status: Exclude<GroupGoalRunStatus, "working">): void => { life?.goalEnded(threadId, runId, status); },
    sessionPassed: (threadId: string, by: DemandActor): void => { life?.sessionPassed(threadId, by); },
    contactName: (lineId: string): string | null => contactName?.(lineId) ?? null,
    sessionCancelled: (threadId: string, person: string | null): void => { life?.sessionCancelled(threadId, person); },
    /** For the boards (demand-board-host.ts). Undefined with the single line off. */
    life: (): DemandLifecycle | undefined => life,
    onChange(listener: () => void): void { heard = listener; },
    /** What a group was asked goes to whoever says who does it (demand-groups.ts). */
    onUnassigned(give: (demand: Demand) => Promise<void>): void { giveOut = give; },
    held: (bot: string): boolean => wakes?.held(bot) === true,
    /** Wakes whoever leads a group, in a conversation of this line. True once the turn began, null while the bot or its
     * conversation is busy, false when it cannot be. */
    async lead(bot: string, line: Line, prompt: string, demand: Demand): Promise<boolean | null> {
      const record = wakes?.store.bot(bot);
      if (!wakes || !turn || !record || wakes.held(bot) || wakes.heldLine(line.id) !== null) return false;
      const place = turn.session(record, line);
      if (!place) return false;
      if (wakes.busy(bot, place)) return null;
      if (wakes.full(bot, place)) { noteWorkWaiting(demand.id, { thread: place.thread, line: line.id }); return null; }
      try { await turn.start(bot, place, prompt, [demand]); return true; } catch (error) {
        return WAITS.has(String((error as { code?: unknown } | null)?.code)) ? null : false;
      }
    },
    asks: (demand: string, person: string): ReturnType<DemandAuthority["asks"]> => authority?.asks(demand, person) ?? [],
    runChanged: (run: RoutineRun): void => { life?.runChanged(run); },
    subjectClosed: (threadId: string, event: string): void => { life?.subjectClosed(threadId, event); },
    /** The person's yes or no to what a demand waits for. */
    authorize: (demand: string, by: string, answer: "yes" | "no", ask?: string): ReturnType<DemandAuthority["authorize"]> => authority?.authorize(demand, by, answer, ask) ?? { ok: false, refused: "not-waiting" },
    wokenWork: (work: string): ReturnType<DemandAuthority["wokenWork"]> => authority?.wokenWork(work),
    /** The line this execution's work came in by, as the demands of its tree say: null for none, undefined when no demand says it. */
    rootLineOf: (run: string): RootLine | null | undefined => life?.rootLineOf(run),
    /** Whether the person may be reminded of this execution now. */
    reminds: (run: string): boolean => life?.reminds(run) ?? true,
    /** The demands of the turns running in this conversation. */
    ofTurn: (threadId: string): string[] => life?.demandsOfTurn(threadId) ?? [],
    /** The same as it ends, when none of it runs any more. */
    ofEndedTurn: (threadId: string): string[] => life?.demandsAt(threadId, Date.now()).map(({ id }) => id) ?? [],
    /** What a turn the server woke owes someone outside, for what it says there (messenger-own-start.ts). */
    own: {
      askedToStop: (threadId: string, ends: boolean): void => { life?.askedToStop(threadId, ends); },
      namedBy(name: (lineId: string) => string | null): void { contactName = name; },
      woke: (threadId: string): boolean => life?.lastBegun(threadId)?.woke === true,
      began: (threadId: string): number | null => life?.lastBegun(threadId)?.at ?? null,
      at: (threadId: string): Demand[] => life?.demandsAt(threadId, Date.now()) ?? [],
      line: (threadId: string): string | null => lines.registry()?.lineOfThread(threadId)?.id ?? null,
      /** With nobody to say yes, it stops and says so on the board. */
      kept(all: readonly Demand[]): void {
        for (const demand of all) {
          const person = demand.person ?? (demand.owner === null ? null : gate?.answersFor(demand.owner, demand.unit) ?? null);
          if (person === null) life?.halt(demand, "access");
          else life?.askedYes([demand.id], person);
        }
      },
    },
  };
}

export type DemandsHost = ReturnType<typeof createDemandsHost>;
