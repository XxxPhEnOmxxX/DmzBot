// Who asked for each turn (ADR 0012), recorded once as the turn begins and read from the server's own
// records, never from a request's body or a model's text. server/identity/turn-authority.ts decides what the turn may do
// with it. Not server/host/acting-person.ts, which lends a person's own apps and stops once anyone else's words join the
// turn: whoever asked for a turn stays the same until it ends, whoever else writes in it or answers its cards.
import { createHash } from "node:crypto";

import { cameByMessenger } from "../messenger-lines.ts";
import type { WorkOrigin } from "../peer-provenance.ts";

/** An author is the person whose routine or webhook started the turn; null when it has none now, and the turn is still
 * the automation's, never a person's request. */
export type TurnOrigin = (
  | { kind: "person"; person: string }
  /** `live`: an agent from outside, whose responsible is asked again on every read (host/external-agents.ts). It holds the
   * bots its work was handed on to, besides the agent's own. */
  /** An outside contact's turn is one of these too, with nobody beyond. */
  | { kind: "author"; person: string | null; item?: string; live?: readonly string[] }
  | { kind: "handoff"; from: TurnOrigin }
  /** `among`: the people whose own lines opened a turn that is no single person's (askersOf). */
  | { kind: "none"; among?: readonly string[] }
  /** `messenger`: words that came through a messenger are in it, a person's or an automation's that nobody confirmed on
   * the web, so it holds nothing administrative.
   * `woken`: the server began it for a demand (ADR 0036), so nobody is there, whoever it acts for. */
) & { messenger?: true; woken?: true };

const PERSON = /^p_[\w-]{22}$/;
const NOBODY: TurnOrigin = { kind: "none" };
/** Work handed on can start long after the turn that handed it on ended, so ended turns are kept, this many. */
const MAX_TURNS = 20_000;

/** The same for all of one turn's lines in the activity log, and nothing of the conversation in it. */
const turnKey = (threadId: string, generation: string): string => createHash("sha256").update(`${threadId}\n${generation}`).digest("base64url").slice(0, 22);

export function actorOf(origin: TurnOrigin): string | null {
  if (origin.kind === "handoff") return actorOf(origin.from);
  return origin.kind === "none" ? null : origin.person;
}

const byMessenger = (origin: TurnOrigin): boolean => origin.messenger === true || (origin.kind === "handoff" && byMessenger(origin.from));

const wokenIn = (origin: TurnOrigin): boolean => origin.woken === true || (origin.kind === "handoff" && wokenIn(origin.from));

function askersIn(origin: TurnOrigin): readonly string[] {
  if (origin.kind === "handoff") return askersIn(origin.from);
  if (origin.kind === "none") return origin.among ?? [];
  return origin.kind === "person" ? [origin.person] : [];
}

export function authorOrigin(item: { createdBy?: string } | null | undefined): TurnOrigin {
  return item?.createdBy && PERSON.test(item.createdBy) ? { kind: "author", person: item.createdBy } : NOBODY;
}

type Line = { id: string; role: string; peerAsk?: unknown; relayed?: boolean; via?: string; queueId?: string; sender?: { id?: string }; sendId?: string };

/** The lines a turn opened with: their one sender, or nobody when they are not all the same person's own. */
export function personOrigin(lines: ReadonlyArray<Line | undefined>): TurnOrigin {
  const senders = new Set(lines.map((line) => (line?.role === "user" && !line.peerAsk && !line.relayed && line.via !== "api" ? line.sender?.id : undefined)));
  const [person] = senders;
  const far = lines.some(cameByMessenger) ? { messenger: true as const } : {};
  if (senders.size === 1 && person && PERSON.test(person)) return { kind: "person", person, ...far };
  const among = [...senders].filter((sender): sender is string => sender !== undefined && PERSON.test(sender));
  return among.length ? { kind: "none", among, ...far } : NOBODY;
}

export interface TurnRecords {
  lines(threadId: string): readonly Line[];
  /** The first turn of the chain this handed-on work belongs to: its generation, and its conversation. */
  root(workId: string): { id: string; threadId: string } | undefined;
  /** Who asked for the work, as saved with it (HandedPeople): all a restart leaves of the chain's first turn. */
  handedFor(workId: string): string | undefined;
  /** Whoever the routine, webhook or app event behind this run belongs to now (host/automation-authority.ts). */
  runAuthor?(runId: string): string | undefined;
  /** The routine, webhook, app event or channel that run belongs to. */
  runItem?(runId: string): string | undefined;
  /** Whether the words of that automation, or those that run was given, wait for its author's yes on the web. */
  unconfirmed?(itemId: string): boolean;
  unconfirmedRun?(runId: string): boolean;
  /** Whether the turn that handed this work on had words from a messenger in it, as saved with it (HandedPeople). */
  handedByMessenger?(workId: string): boolean;
  /** The routine whose run began this handed-on work, as the coordinator saved it with it. */
  routineOfWork?(workId: string): string | undefined;
  /** The automation whose turn handed this work on, as saved with it (HandedPeople). */
  automationOfWork?(workId: string): string | undefined;
  /** Whether that automation is paused for what its author may not do now (host/automation-authority.ts). */
  pausedForAuthority?(itemId: string): boolean;
  /** Set when the first turn of this work's chain, as saved, was one the server woke a bot for (demands/authority.ts). */
  wokenWork?(workId: string): Wake | undefined;
  /** Whoever that routine belongs to now. */
  routineAuthor?(routineId: string): string | undefined;
  /** The agent from outside whose hand-off began this work, with its responsible; `beyond`: the other bots it went through. */
  externalOfWork?(workId: string): { id: string; person: string; beyond: readonly string[] } | undefined;
  /** Of an outside contact's conversation: the link it came by, and who answers for it now. */
  contactOf?(threadId: string): { person: string | null; item?: string } | undefined;
  /** The responsible of that agent or link, while they may still act through it. */
  externalPerson?(id: string): string | undefined;
  /** Whether that person can chat with every one of these bots now. */
  externalReaches?(person: string, botIds: readonly string[]): boolean;
}

/** What a woken turn is for: an automation's demand has that automation's authority. */
export interface Wake { automation?: string; /** Of the work it goes on with: words from a messenger stay marked, also once their automation was confirmed. */ origin?: WorkOrigin }

/** A one-on-one conversation's latest request (index.ts directRequestOwners). */
type DirectRequest = { generations: ReadonlySet<string>; messageId?: string; automation?: unknown; automationRunId?: string; origin?: WorkOrigin };

export function createTurnActors(records: TurnRecords) {
  const turns = new Map<string, TurnOrigin>();
  const latest = new Map<string, TurnOrigin>();
  const latestKeys = new Map<string, string>();
  const latestTurns = new Map<string, string>();
  /** Turns a messenger's line joined while they ran, by how many. */
  const joinedByMessenger = new Map<string, number>();
  const keyOf = (threadId: string, generation: string) => `${threadId}\n${generation}`;
  /** Who asked for each ended turn, by the engine's own turn id: read after the next turn may have begun. */
  const ended = new Map<string, { person: string; automation: boolean }>();
  const beganByAutomation = (origin: TurnOrigin | undefined): boolean =>
    origin?.kind === "handoff" ? beganByAutomation(origin.from) : origin?.kind === "author";
  const marked = (origin: TurnOrigin, far: boolean | undefined): TurnOrigin => (far && !byMessenger(origin) ? { ...origin, messenger: true } : origin);
  /** A turn's origin as what comes from it inherits it. */
  const inherited = (key: string): TurnOrigin | undefined => {
    const origin = turns.get(key);
    return origin && marked(origin, joinedByMessenger.has(key));
  };
  const handedOn = (person: string | undefined): TurnOrigin =>
    person && PERSON.test(person) ? { kind: "handoff", from: { kind: "person", person } } : NOBODY;

  /** Security invariant: of an automation that is gone, the work is still the automation's, for nobody, and never the
   * request of whoever was saved with it. */
  const ofRoutine = (routineId: string, stopped = false): TurnOrigin =>
    marked({ kind: "handoff", from: { kind: "author", person: stopped ? null : actorOf(authorOrigin({ createdBy: records.routineAuthor?.(routineId) })), item: routineId } }, records.unconfirmed?.(routineId));
  /** The run's author, and which automation it is. */
  const ofRun = (runId: string): TurnOrigin => {
    const origin = authorOrigin({ createdBy: records.runAuthor?.(runId) }), item = records.runItem?.(runId);
    return marked(origin.kind === "author" && item !== undefined ? { ...origin, item } : origin, records.unconfirmedRun?.(runId));
  };
  const itemOf = (origin: TurnOrigin | undefined): string | undefined =>
    origin?.kind === "handoff" ? itemOf(origin.from) : origin?.kind === "author" ? origin.item : undefined;

  /** Security invariant: every turn of an outside contact's conversation is its link's work, whoever wrote the line, so
   * nobody's authority but what that link was given is in reach of what the contact says. */
  const ofContact = (threadId: string): TurnOrigin | undefined => {
    const link = records.contactOf?.(threadId);
    return link && { kind: "author", person: link.person, ...(link.item === undefined ? {} : { item: link.item }), live: [], messenger: true };
  };

  /** Security invariant: work in a chain acts for whoever the chain's first turn acted for, whatever its own conversation says. */
  function chainOrigin(workId: string): TurnOrigin {
    const outsider = records.externalOfWork?.(workId);
    if (outsider) return { kind: "handoff", from: { kind: "author", person: outsider.person, item: outsider.id, live: outsider.beyond } };
    const root = records.root(workId);
    const from = root && inherited(keyOf(root.threadId, root.id));
    if (!from) {
      const contact = root && ofContact(root.threadId);
      const wake = records.wokenWork?.(workId);
      if (contact) return { kind: "handoff", from: contact, ...(wake ? { woken: true as const } : {}) };
      // An automation's work stays its own after a restart, whatever person was saved with it (2026-12-17-30, 2026-12-28-08).
      const kept = records.routineOfWork?.(workId) ?? records.automationOfWork?.(workId);
      const origin = wake?.automation ? ofRoutine(wake.automation) : kept ? ofRoutine(kept, records.pausedForAuthority?.(kept)) : handedOn(records.handedFor(workId));
      return marked(wake ? { ...origin, woken: true } : origin, records.handedByMessenger?.(workId));
    }
    return root.id === workId ? from : { kind: "handoff", from };
  }

  function directOrigin(threadId: string, request: DirectRequest, joined: readonly string[], wake?: Wake): TurnOrigin {
    if (wake?.automation) return marked(ofRoutine(wake.automation), wake.origin?.messenger);
    // A routine's, webhook's or app event's turn is its author's; a run with none is nobody's.
    if (request.automationRunId) return ofRun(request.automationRunId);
    if (request.automation !== undefined) return NOBODY;
    const earlier = [...request.generations].flatMap((generation) => inherited(keyOf(threadId, generation)) ?? []);
    if (earlier.length) return marked(earlier[0]!, earlier.some(byMessenger));
    if (request.origin?.kind === "user" && request.origin.person) return marked(handedOn(request.origin.person), request.origin.messenger);
    if (request.origin?.kind === "outside" && request.origin.routine) return marked(ofRoutine(request.origin.routine), request.origin.messenger);
    if (!request.messageId) return NOBODY;
    const lines = records.lines(threadId);
    return personOrigin([request.messageId, ...joined].map((id) => lines.find((line) => line.id === id)));
  }

  const firstOf = (origin: TurnOrigin): TurnOrigin => (origin.kind === "handoff" ? firstOf(origin.from) : origin);
  /** Security invariant: work from outside never gives its responsible's authority on a bot they can't chat with, nor after
   * it went through one. */
  const beyondReach = (origin: TurnOrigin): boolean => {
    const first = firstOf(origin);
    return first.kind === "author" && first.live !== undefined && first.live.length > 0 && !(first.person && records.externalReaches?.(first.person, first.live));
  };
  /** Security invariant: a turn never acts with more than its agent's responsible has at this moment. */
  const actorNow = (origin: TurnOrigin): string | null => {
    const first = firstOf(origin);
    if (first.kind === "author" && first.live && (first.item === undefined || records.externalPerson?.(first.item) !== first.person)) return null;
    return beyondReach(origin) ? null : actorOf(origin);
  };

  /** Once per turn: whoever asked for it never changes while it runs. */
  function registerTurnActor(threadId: string, generation: string, origin: TurnOrigin): void {
    const key = keyOf(threadId, generation);
    if (turns.has(key)) return;
    turns.set(key, origin);
    latest.set(threadId, origin);
    latestKeys.set(threadId, turnKey(threadId, generation));
    latestTurns.set(threadId, key);
    if (turns.size <= MAX_TURNS) return;
    const oldest = turns.keys().next().value!;
    turns.delete(oldest);
    joinedByMessenger.delete(oldest);
  }

  return {
    registerTurnActor,
    turnEnded(threadId: string, generation: string, turnId: string): void {
      const origin = turns.get(keyOf(threadId, generation)), person = origin && actorNow(origin);
      if (!person) return;
      ended.set(keyOf(threadId, turnId), { person, automation: beganByAutomation(origin) });
      if (ended.size > MAX_TURNS) ended.delete(ended.keys().next().value!);
    },
    /** Exactly that turn's asker, or nobody: never a later turn's. */
    endedTurnActor: (threadId: string, turnId: string | undefined): string | null =>
      (turnId ? ended.get(keyOf(threadId, turnId))?.person : undefined) ?? null,
    /** The same, only when that person asked for it: an automation's turn acts for its author, who asked for nothing. */
    endedRequester(threadId: string, turnId: string | undefined): string | null {
      const turn = turnId ? ended.get(keyOf(threadId, turnId)) : undefined;
      return turn && !turn.automation ? turn.person : null;
    },
    /** Whom this conversation's latest turn acted for; after a restart, whoever wrote its latest line of a person. */
    lastActorOf(threadId: string): string | null {
      return actorNow(latest.get(threadId) ?? personOrigin([records.lines(threadId).findLast((line) => line.role === "user")]));
    },
    /** This conversation's latest turn, for the activity log: who or which automation it acts for (host/bot-authored.ts). */
    latestTurn(threadId: string): { key: string; person: string | null; automation?: string; woken?: true } | null {
      const origin = latest.get(threadId), key = latestKeys.get(threadId);
      if (!origin || key === undefined) return null;
      const automation = itemOf(origin);
      return { key, person: actorNow(origin), ...(automation === undefined ? {} : { automation }), ...(wokenIn(origin) ? { woken: true as const } : {}) };
    },
    /** Whom the chain of this handed-on work began with: who may stop it, and nothing else. */
    workActorOf: (workId: string): string | null => actorOf(chainOrigin(workId)),
    /** A turn a routine, webhook or app event began, however many hand-offs later. */
    byAutomation: (threadId: string, generation: string): boolean => beganByAutomation(turns.get(keyOf(threadId, generation))),
    /** The automation that began this turn's work, however many hand-offs later; none where its authority does not reach, so
     * no mandate applies there. */
    automationOf(threadId: string, generation: string): string | undefined {
      const origin = turns.get(keyOf(threadId, generation));
      return origin && !beyondReach(origin) ? itemOf(origin) : undefined;
    },
    /** The same, for the work the turn hands on to be known by after a restart. None for what an agent from outside or a
     * contact asked for: those are known by their own records (externalOfWork, contactOf). */
    automationKept(threadId: string, generation: string): string | undefined {
      const origin = turns.get(keyOf(threadId, generation)), first = origin && firstOf(origin);
      return first?.kind === "author" && !first.live ? first.item : undefined;
    },
    /** The server began this turn, or the work it is part of, for a demand: nobody is in it. */
    woken(threadId: string, generation: string): boolean {
      const origin = turns.get(keyOf(threadId, generation));
      return origin !== undefined && wokenIn(origin);
    },
    /** What this turn is to a person: `own`, their message began it; `passed`, a bot passed on what they asked for; `nobody`,
     * an automation, a demand, somebody from outside, two people's lines at once or what is not known. */
    beganBy(threadId: string, generation: string): "own" | "passed" | "nobody" {
      const origin = turns.get(keyOf(threadId, generation));
      if (!origin || wokenIn(origin) || firstOf(origin).kind !== "person" || !actorNow(origin)) return "nobody";
      return origin.kind === "person" ? "own" : "passed";
    },
    /** Whether a person's words that came through a messenger are in this turn or in what it works for (spec 2026-12-27-84, D4). */
    throughMessenger(threadId: string, generation: string): boolean {
      const origin = inherited(keyOf(threadId, generation));
      return origin !== undefined && byMessenger(origin);
    },
    /** The same of the turn a conversation had last, or of the chain `workId` belongs to: for what the server sets up after it. */
    lastThroughMessenger(threadId: string, workId?: string): boolean {
      const key = latestTurns.get(threadId), origin = workId ? chainOrigin(workId) : key === undefined ? undefined : inherited(key);
      return origin !== undefined && byMessenger(origin);
    },
    /** A messenger's line is about to go into this conversation, maybe into the turn that runs. Security invariant: called
     * before the line is handed over, so the turn never reads it with more than it may; what comes back undoes it, for a
     * line that did not join. */
    messengerJoins(threadId: string): () => void {
      const key = latestTurns.get(threadId);
      if (key === undefined) return () => {};
      joinedByMessenger.set(key, (joinedByMessenger.get(key) ?? 0) + 1);
      let left = false;
      return () => {
        if (left) return;
        left = true;
        const others = (joinedByMessenger.get(key) ?? 1) - 1;
        if (others > 0) joinedByMessenger.set(key, others); else joinedByMessenger.delete(key);
      };
    },
    /** Who wrote the lines that opened this very turn; null for handed-on work, an automation or two people's lines. */
    ownLineOf(threadId: string, generation: string): string | null {
      const origin = turns.get(keyOf(threadId, generation));
      return origin?.kind === "person" ? origin.person : null;
    },
    /** Whose own request this turn is, however many hand-offs later: several when their lines were joined, none for an
     * automation's turn (host/approval-floor.ts). */
    askersOf(threadId: string, generation: string): readonly string[] {
      const origin = turns.get(keyOf(threadId, generation));
      return origin ? askersIn(origin) : [];
    },
    turnActorOf(threadId: string, generation: string): string | null {
      const origin = turns.get(keyOf(threadId, generation));
      return origin ? actorNow(origin) : null;
    },
    /** A one-on-one turn that has just begun. `joined`: the queued lines it opened with besides its request's own. */
    directTurn(threadId: string, generation: string, request: DirectRequest | undefined, { workId, joined = [], wake }: { workId?: string; joined?: readonly string[]; wake?: Wake }): void {
      const origin = workId ? chainOrigin(workId) : ofContact(threadId) ?? (request ? directOrigin(threadId, request, joined, wake) : NOBODY);
      registerTurnActor(threadId, generation, wake ? { ...origin, woken: true } : origin);
    },
    /** A room member's turn that has just begun, for the person's line its run answers or the goal that line set; a routine's
     * goal is its author's. */
    roomTurn(threadId: string, generation: string, run: { openingMessageId?: string; queuedQueueIds?: readonly string[]; goalRun?: { runId: string }; wake?: Wake & { person?: string } } | undefined, workId?: string): void {
      if (workId) return registerTurnActor(threadId, generation, chainOrigin(workId));
      // Security: others write in a room, so it acts for nobody; what the bot may do alone is still its person's to give.
      if (run?.wake) return registerTurnActor(threadId, generation, { ...marked(run.wake.automation ? ofRoutine(run.wake.automation) : run.wake.person ? { kind: "none", among: [run.wake.person] } : NOBODY, run.wake.origin?.messenger), woken: true });
      const author = run?.goalRun ? ofRun(run.goalRun.runId) : NOBODY;
      if (author.kind === "author") return registerTurnActor(threadId, generation, author);
      if (!run?.openingMessageId) return registerTurnActor(threadId, generation, NOBODY);
      const queued = new Set(run.queuedQueueIds ?? []), lines = records.lines(threadId);
      registerTurnActor(threadId, generation, personOrigin([
        lines.find((line) => line.id === run.openingMessageId),
        ...lines.filter((line) => line.queueId !== undefined && queued.has(line.queueId)),
      ]));
    },
  };
}
