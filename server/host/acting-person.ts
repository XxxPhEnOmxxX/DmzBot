// Who a turn acts for on a Team Cloud: the person whose own words provably began its work, so it may use that person's
// own apps and MCP servers (server/host/team-connections-host.ts decides with it). Read only from the harness's records,
// never from model text:
//   - their own line started this turn in a one-on-one conversation, or began the run a room member answers (a run that
//     joined several queued lines, only when every one of them is theirs);
//   - work handed on (delegated, assigned or consulted work, or a thread a bot opened for it) acts for whoever the turn
//     that handed it on acted for at that moment, kept with the handed-on work so a restart keeps it.
// A turn acts for nobody once another person's words joined it after it began: a line of theirs in the conversation, or
// their answer to one of its cards. A routine, a webhook, an outside app and a bot's own work act for nobody. A person's
// own routine only uses their connections (connectionPerson, with host/own-routine.ts): it is never their request.
import { readFileSync } from "node:fs";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { answeredByPerson } from "../cloud-lending.ts";
import type { WorkOrigin } from "../peer-provenance.ts";
import { handoffQuestion } from "../runtime-coordinator.ts";

export const HANDED_PEOPLE_FILE = "handed-people.json";

const PERSON = /^p_[\w-]{22}$/;
const WORK = /^[\w-]{1,128}$/;
/** As long as the coordinator keeps finished work, and no more entries than a busy team hands on in that time. */
const KEEP_MS = 30 * 24 * 60 * 60_000;
const MAX_ENTRIES = 20_000;
const REFUSED_LENGTH = 200, REFUSED_MOST = 20;

type Card = { answered?: string; answeredText?: string; dismissed?: boolean; autoApplied?: boolean; answeredBy?: { kind: string; person?: string } };
export type ActingLine = {
  id: string; at: number; role: string; peerAsk?: unknown; steered?: boolean; relayed?: boolean; queueId?: string; sender?: { id?: string }; card?: Card;
};
/** A one-on-one conversation's latest request (index.ts directRequestOwners). */
export type DirectRequest = {
  generation: string; generations: ReadonlySet<string>; messageId?: string; stopped?: boolean; automation?: unknown; automationRunId?: string; origin?: WorkOrigin;
};
/** Handed-on work a room member does: whom it acts for, and since when the room's words count against it. */
export type HandedRun = { person: string; since: number };
/** A room run (index.ts GroupTurnOperation, server/host/room-turns.ts): the person's line it answers, the queued
 * lines it joined, or the handed-on work it does. */
export type RoomRun = { requestMessageId?: string; cancelled: boolean; queuedQueueIds?: readonly string[]; handedFor?: HandedRun; /** A room goal's run. */ goalRun?: { runId: string } };

const fileSchema = z.object({
  v: z.literal(1),
  work: z.record(z.string().regex(WORK), z.object({ person: z.string().regex(PERSON), at: z.number().int().nonnegative(), lends: z.literal(true).optional(), run: z.string().min(1).max(512).optional(), messenger: z.literal(true).optional() })),
  /** Who asked for work that acts for nobody (a room goal's step handed it on). Security invariant: read only to decide who
   * may stop it and with whose permissions it runs, never to lend a person's apps, computer or connections. */
  askers: z.record(z.string().regex(WORK), z.object({ person: z.string().regex(PERSON), at: z.number().int().nonnegative(), messenger: z.literal(true).optional() })).optional(),
  /** The automation whose turn handed the work on. Security invariant: only which one it is, never who may answer for it nor
   * a run of it, so what it may do is read again from what the automation is now (host/turn-actor.ts). */
  automations: z.record(z.string().regex(WORK), z.object({ item: z.string().min(1).max(512), at: z.number().int().nonnegative(), messenger: z.literal(true).optional() })).optional(),
  /** What the work was refused for lack of authorisation, by permission or tool, until it ends (host/refused-work.ts). */
  refused: z.record(z.string().regex(WORK), z.object({ what: z.array(z.string().max(REFUSED_LENGTH)).max(REFUSED_MOST), at: z.number().int().nonnegative() })).optional(),
});

/** Whom each piece of handed-on work acts for, recorded once as it is handed on. A missing or damaged file holds nobody:
 * it never grants anything by being absent. */
export class HandedPeople {
  readonly #file: string;
  readonly #now: () => number;
  readonly #work = new Map<string, { person: string; at: number; lends?: true; run?: string; messenger?: true }>();
  readonly #askers = new Map<string, { person: string; at: number; messenger?: true }>();
  readonly #automations = new Map<string, { item: string; at: number; messenger?: true }>();
  readonly #refused = new Map<string, { what: string[]; at: number }>();

  constructor(file: string, now: () => number = Date.now) {
    this.#file = file;
    this.#now = now;
    try {
      const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
      if (parsed.success) {
        for (const [id, entry] of Object.entries(parsed.data.work)) this.#work.set(id, entry);
        for (const [id, entry] of Object.entries(parsed.data.askers ?? {})) this.#askers.set(id, entry);
        for (const [id, entry] of Object.entries(parsed.data.automations ?? {})) this.#automations.set(id, entry);
        for (const [id, entry] of Object.entries(parsed.data.refused ?? {})) this.#refused.set(id, entry);
      }
    } catch {
      // none yet, or unreadable: nobody
    }
  }

  /** Work handed on by a turn that acted for `person`; once, so handing the same work on again changes nothing. `lends`: a
   * turn that could use their lent computer when it handed this on, so the work may go on using it. `run`: the person's
   * own routine handed it on, so it lends their connections only, while that run's rule holds. `messenger`: that turn had
   * words from a messenger in it, so the work holds nothing administrative (host/turn-actor.ts). */
  record(workId: string, person: string | null, lends = false, run?: string, messenger = false): void {
    if (!person || !PERSON.test(person) || !WORK.test(workId) || this.#work.has(workId)) return;
    const now = this.#now();
    this.#work.set(workId, { person, at: now, ...(run ? { run } : lends ? { lends: true as const } : {}), ...(messenger ? { messenger: true as const } : {}) });
    this.#save(now);
  }

  /** Who asked for work that `record` keeps for nobody; once. */
  recordAsker(workId: string, person: string | null, messenger = false): void {
    if (!person || !PERSON.test(person) || !WORK.test(workId) || this.#askers.has(workId)) return;
    const now = this.#now();
    this.#askers.set(workId, { person, at: now, ...(messenger ? { messenger: true as const } : {}) });
    this.#save(now);
  }

  /** The automation that handed the work on, with whether words nobody confirmed on the web were in that turn; once. */
  recordAutomation(workId: string, item: string | undefined, messenger = false): void {
    if (!item || item.length > 512 || !WORK.test(workId) || this.#automations.has(workId)) return;
    const now = this.#now();
    this.#automations.set(workId, { item, at: now, ...(messenger ? { messenger: true as const } : {}) });
    this.#save(now);
  }

  refuse(workId: string, what: string): void {
    const had = this.#refused.get(workId)?.what ?? [], said = what.slice(0, REFUSED_LENGTH);
    if (!WORK.test(workId) || had.includes(said) || had.length >= REFUSED_MOST) return;
    const now = this.#now();
    this.#refused.set(workId, { what: [...had, said], at: now });
    this.#save(now);
  }

  refusals(workId: string): readonly string[] {
    return this.#refused.get(workId)?.what ?? [];
  }

  /** The work ended, and whoever handed it on was told. */
  forgetRefusals(workId: string): void {
    if (this.#refused.delete(workId)) this.#save(this.#now());
  }

  #save(now: number): void {
    for (const kept of [this.#work, this.#askers, this.#automations, this.#refused]) {
      for (const [id, entry] of kept) if (now - entry.at > KEEP_MS) kept.delete(id);
      while (kept.size > MAX_ENTRIES) kept.delete(kept.keys().next().value!);
    }
    try {
      const askers = this.#askers.size ? { askers: Object.fromEntries(this.#askers) } : {};
      const automations = this.#automations.size ? { automations: Object.fromEntries(this.#automations) } : {};
      const refused = this.#refused.size ? { refused: Object.fromEntries(this.#refused) } : {};
      writeFileAtomic(this.#file, `${JSON.stringify({ v: 1, work: Object.fromEntries(this.#work), ...askers, ...automations, ...refused })}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`handed-on work: could not save ${this.#file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  get(workId: string): { person: string; at: number; lends?: true; run?: string } | undefined {
    return this.#work.get(workId);
  }

  asker(workId: string): string | undefined {
    return this.#askers.get(workId)?.person;
  }

  automation(workId: string): string | undefined {
    return this.#automations.get(workId)?.item;
  }

  byMessenger(workId: string): boolean {
    return [this.#work, this.#askers, this.#automations].some((kept) => kept.get(workId)?.messenger === true);
  }
}

/** A person's own line: theirs as the server recorded it, never a bot's relayed one. */
const linePerson = (line: ActingLine | undefined): string | undefined =>
  line?.role === "user" && !line.peerAsk && line.sender?.id && PERSON.test(line.sender.id) ? line.sender.id : undefined;

/** No one else's words joined the work since `since`: no line of another person's (and no line sent into a running turn
 * by someone the server can't name), and no answer of theirs to a card. */
export function onlyTheirs(thread: readonly ActingLine[], person: string, since: number): boolean {
  return !thread.some((line) => line.at >= since && (
    (line.role === "user" && !line.peerAsk && (line.sender?.id ? line.sender.id !== person : line.steered === true || line.relayed === true))
    || (answeredByPerson(line.card) && line.card!.answeredBy?.kind === "session" && line.card!.answeredBy.person !== person)));
}

/** A handed-on origin names the person the work acts for, and only a person's own request can. Security invariant: it
 * lends only on this hop's own record, never from the origin it was built on. */
export function withPerson(origin: WorkOrigin, person: string | null | undefined, lends = false): WorkOrigin {
  if (origin.kind !== "user") return origin;
  const { person: _previous, lends: _inherited, ...rest } = origin;
  return person && PERSON.test(person) ? { ...rest, person, ...(lends ? { lends: true as const } : {}) } : rest;
}

export interface ActingPeopleDeps {
  store: { groupByThread(threadId: string): unknown; messagesFor(threadId: string): readonly ActingLine[] };
  direct(threadId: string): DirectRequest | undefined;
  roomRun(generation: string): RoomRun | undefined;
  handed: HandedPeople;
  /** The person who asked for this turn (turn-actor.ts), when it is not an automation's. */
  asker?(threadId: string, generation: string): string | null;
  /** The automation this turn is of, for the work it hands on to go on being (turn-actor.ts). */
  automation?(threadId: string, generation: string): string | undefined;
  /** Whether words from a messenger are in this turn (turn-actor.ts). */
  throughMessenger?(threadId: string, generation: string): boolean;
  /** Server mode: whose connections this routine run may use (host/own-routine.ts). */
  ownRoutine?(runId: string, threadId?: string): string | null;
}

export function createActingPeople(deps: ActingPeopleDeps) {
  /** The person this turn generation acts for (the conversation's latest when none is named), or null. */
  const requester = (threadId: string, generation?: string): string | null => {
    const thread = deps.store.messagesFor(threadId);
    if (deps.store.groupByThread(threadId)) {
      const run = generation === undefined ? undefined : deps.roomRun(generation);
      if (!run || run.cancelled) return null;
      if (run.requestMessageId) {
        const line = thread.find((message) => message.id === run.requestMessageId);
        const person = linePerson(line);
        if (!line || !person) return null;
        const joined = new Set(run.queuedQueueIds ?? []);
        const since = thread.reduce((first, message) => (message.queueId !== undefined && joined.has(message.queueId) ? Math.min(first, message.at) : first), line.at);
        return onlyTheirs(thread, person, since) ? person : null;
      }
      const handed = run.handedFor;
      return handed && onlyTheirs(thread, handed.person, handed.since) ? handed.person : null;
    }
    const request = deps.direct(threadId);
    const turn = generation ?? request?.generation;
    if (!request || !turn || request.stopped || !request.generations.has(turn) || request.automation !== undefined) return null;
    if (request.messageId) {
      const line = thread.find((message) => message.id === request.messageId);
      const person = linePerson(line);
      if (line && person) return onlyTheirs(thread, person, line.at) ? person : null;
    }
    // Work handed on into a conversation of its own: nobody else may have written in it at all.
    const handed = request.origin?.kind === "user" ? request.origin.person : undefined;
    return handed && onlyTheirs(thread, handed, 0) ? handed : null;
  };
  /** The routine run of their own that a one-on-one turn works for, itself or handed on, with its author. */
  const routine = (threadId: string, generation?: string): { person: string; run: string } | null => {
    const request = deps.direct(threadId);
    const turn = generation ?? request?.generation;
    if (!deps.ownRoutine || deps.store.groupByThread(threadId) || !request || !turn || request.stopped || !request.generations.has(turn)) return null;
    const own = request.automationRunId;
    const run = own ?? (request.origin?.kind === "outside" && !request.origin.event ? request.origin.run : undefined);
    const person = run ? deps.ownRoutine(run, own ? threadId : undefined) : null;
    if (!run || !person) return null;
    const thread = deps.store.messagesFor(threadId);
    const since = own ? thread.find((message) => message.id === request.messageId)?.at ?? 0 : 0;
    return onlyTheirs(thread, person, since) ? { person, run } : null;
  };
  /** This one-on-one turn began with a line that names no sender (the desktop app's own window), and nobody's words
   * joined it since: no named person's line, no line sent in by someone the server can't name, no card answer. */
  const unnamedAlone = (threadId: string, generation: string): boolean => {
    const request = deps.direct(threadId);
    if (deps.store.groupByThread(threadId) || !request?.messageId || request.stopped || !request.generations.has(generation) || request.automation !== undefined) return false;
    const thread = deps.store.messagesFor(threadId);
    const line = thread.find((message) => message.id === request.messageId);
    return Boolean(line && line.role === "user" && !line.peerAsk && !line.sender?.id && !line.steered && !line.relayed && onlyTheirs(thread, "", line.at));
  };
  return {
    requester,
    /** Whose own connections serve this turn: who asked for it, or the author of their own routine. Security invariant:
     * only for reaching their accounts, never for what is theirs as a person (memory, About me, asks, hand-ons). */
    connectionPerson: (threadId: string, generation?: string): string | null => requester(threadId, generation) ?? routine(threadId, generation)?.person ?? null,
    /** This turn is the person's own routine's, itself or work it handed on (host/own-routine.ts): the one thing besides
     * their own request that lets their DmzBot hand work on. */
    ownRoutineBehind: (threadId: string, generation?: string): boolean => routine(threadId, generation) !== null,
    /** The origin of a thread this turn opens: it keeps the run of their own routine, and no other. */
    openedOrigin(turn: { threadId: string; generation: string }, origin: WorkOrigin): WorkOrigin {
      if (origin.kind !== "outside") return origin;
      const { run: _inherited, ...rest } = origin;
      const own = routine(turn.threadId, turn.generation);
      return own && rest.routine && !rest.event ? { ...rest, run: own.run } : rest;
    },
    /** Work this turn hands on now acts for whoever this turn acts for; the first hand-on of a turn that started its
     * work is kept for that turn too, so it still acts for them if a restart runs it again. `lends`: this turn could use
     * the person's lent computer (cloud-lending-turns handsOnLending). `lender`: whom work that `lends` acts for when the
     * turn began with an unnamed line (the desktop app's own window on a server of one person's own) nobody else joined. */
    handOn(turn: { threadId: string; generation: string }, work: { id: string; rootId: string }, lends = false, lender?: string): void {
      const person = requester(turn.threadId, turn.generation) ?? (lends && lender && unnamedAlone(turn.threadId, turn.generation) ? lender : null);
      const own = person ? null : routine(turn.threadId, turn.generation);
      const far = deps.throughMessenger?.(turn.threadId, turn.generation) === true;
      const automation = deps.automation?.(turn.threadId, turn.generation);
      const record = (id: string) => {
        deps.handed.record(id, person ?? own?.person ?? null, lends, own?.run, far);
        deps.handed.recordAutomation(id, automation, far);
      };
      record(work.id);
      if (!person && !own) deps.handed.recordAsker(work.id, deps.asker?.(turn.threadId, turn.generation) ?? null, far);
      if (work.rootId === turn.generation) record(work.rootId);
    },
    /** A handed-on origin with the person its work was handed on for, if any. */
    handedOrigin(from: WorkOrigin, workId: string): WorkOrigin {
      const handed = deps.handed.get(workId);
      const origin = deps.handed.byMessenger(workId) ? { ...from, messenger: true as const } : from;
      if (handed?.run && origin.kind === "outside") return origin.routine && !origin.event ? { ...origin, run: handed.run } : origin;
      return withPerson(origin, handed?.run ? null : handed?.person, handed?.lends === true);
    },
    automationOfWork: (workId: string): string | undefined => deps.handed.automation(workId),
    handedByMessenger: (workId: string): boolean => deps.handed.byMessenger(workId),
    /** What a room member doing handed-on work acts for: the room's words since it was handed on count against it. */
    handedRun(workId: string): HandedRun | undefined {
      const entry = deps.handed.get(workId);
      return entry && !entry.run ? { person: entry.person, since: entry.at } : undefined;
    },
    /** Who asked for this handed-on work, whether or not it may act for them: for its stop and its permissions only. */
    askerOfWork: (workId: string): string | undefined => {
      const entry = deps.handed.get(workId);
      return entry ? (entry.run ? undefined : entry.person) : deps.handed.asker(workId);
    },
  };
}

export type ActingPeople = ReturnType<typeof createActingPeople>;

type HandedBack = { ok: boolean; text: string; question?: string | null; evidence?: unknown; cards?: { question: string; ids: string[] }; privateQuestion?: boolean; approvalAsk?: string };
type Place = { child: string | null; parent: string | null };

/** Work in one person's private chat, for a requester whose chat is not that one: its words stay with that person. */
export const keptPrivate = (place: Place): boolean => Boolean(place.child) && place.parent !== place.child;

/** What work that ran in one person's private chat hands back to a place others read: where its result is, never the
 * result, which may hold what their own apps brought back or their private notes (a private chat never reaches a room:
 * server/host/room-access.ts). A question it ends on stays a question, with its words left in their chat. Work handed
 * back into the same person's private chat keeps everything. */
export function privateHandBack<T extends HandedBack>(outcome: T, place: Place & { bot: string; person: string }): T {
  if (!keptPrivate(place)) return outcome;
  const where = `${place.bot}'s chat with ${place.person}`;
  const question = `${place.bot} has a question for ${place.person}, in ${where}.`;
  const { evidence: _evidence, ...rest } = outcome;
  const asks = handoffQuestion(outcome) !== undefined;
  return {
    ...rest,
    text: asks ? `NEEDS INPUT: ${question}` : `${outcome.ok ? "Done" : "It stopped before it finished"}. The result is in ${where}.`,
    ...(outcome.question === undefined ? {} : { question: asks ? question : null }),
    ...(outcome.cards ? { cards: { ...outcome.cards, question } } : {}),
    ...(outcome.approvalAsk ? { approvalAsk: question } : {}),
    ...(asks || outcome.cards || outcome.approvalAsk ? { privateQuestion: true } : {}),
  } as T;
}
