// A demand follows its executions: it opens in the write that begins one, and each end of a turn decides what is left of
// it, whatever ended the turn. It never decides for the execution: a demand that cannot be written is logged and left.
import { DEMAND_LIMITS, isClosed, isFollowed, type Demand, type DemandActor, type DemandEventKind, type DemandPatch, type DemandReason, type DemandRequester, type DemandRun, type NewDemand, type RootLine } from "../../shared/demands.ts";
import { type FollowUps, USUAL_FOLLOW_UPS } from "../../shared/follow-ups.ts";
import type { GroupGoalRunStatus } from "../../shared/group-goal-run.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { stoppedByPerson } from "../host/finished-work.ts";
import { clip } from "../host/text-clip.ts";
import type { RoutineRun } from "../routines.ts";
import type { RuntimeStore } from "../runtime/store.ts";
import type { Origin } from "../../shared/work-origin.ts";
import { isTerminal } from "../runtime/tree.ts";
import type { Assignment, EventKind } from "../runtime/types.ts";
import type { AutomationSource } from "./automation-source.ts";
import { createEscalation, type EscalateDeps } from "./escalate.ts";
import { nextAsk } from "./follow-up.ts";
import { onClosed } from "./links.ts";
import { afterTurn, afterWake, close, DEFAULT_CHECK_MS, type Declared, type TurnEnd } from "./rules.ts";
import { type DemandStore, openDemands } from "./store.ts";
import type { WakeReason } from "./wake-prompt.ts";

export interface DemandLine {
  id: string;
  label: string;
  /** A session of work, which ends with its last demand. A person's conversation and a room never are. */
  session: boolean;
}

export type GoalEnd = Exclude<GroupGoalRunStatus, "working">;

export interface DemandLifecycleDeps {
  now(): number;
  /** Whom this root's turn is for, and the automation that began it; null when nobody asked for anything in it. */
  who(root: Assignment): { person: string | null; automation?: string } | null;
  /** Null when the work has no line: then nobody is owed anything. */
  lineOf(of: { bot: string; thread: string; room?: string; person: string | null }): DemandLine | null;
  /** The line that this conversation is of, also one that a line's conversation opened; null for any other. */
  rootLine(thread: string): RootLine | null;
  /** The conversation, of another bot, that this one took over from; null for any other. */
  passedFrom?(thread: string): string | null;
  /** The short state of a session of work: whether its words are being written, and whether they list something to do. */
  words: { writing(thread: string): boolean; pending(thread: string): boolean };
  /** The runs of routines, webhooks and channels; without it a run is read as its turn alone. */
  automations?: AutomationSource;
  /** How often this bot asks again; without it, or undefined, the usual. */
  followUps?(bot: string): FollowUps | undefined;
  quietUntil?(person: string, at: number): number | null;
  /** The way up to a resource bot; without it nothing goes up. */
  raise?: EscalateDeps;
  sessionDone(thread: string, outcome: "done" | "cancelled"): void;
  /** Nothing tells any more what this conversation had read since then (fresh-start.ts). */
  conversationLost(thread: string, since: number): boolean;
  /** The work of this execution was handed over from a messenger. */
  handedByMessenger?(run: string): boolean;
  log(line: string): void;
  /** A demand was written: a check may be due sooner. */
  changed?(): void;
}

const SERVER: DemandActor = { kind: "server" };
const same = (a: DemandRequester, b: DemandRequester): boolean => a.kind === b.kind && a.ref === b.ref;
const shown = (text: string, max: number): string => clip(redactSecretsInText(text), max);
const threadOf = (run: Assignment): string => run.assignee.destination.threadId;

const CLOSED_FIRST: readonly RootLine["origin"][] = ["contact", "group", "item", "room", "person"];
/** Security: what does not say its line counts as a contact's, the most closed. */
const lineFrom = ({ rootLine }: Demand): RootLine | null => (rootLine === undefined ? { origin: "contact", id: null } : rootLine);
const mostClosed = (lines: readonly (RootLine | null)[]): RootLine | null =>
  lines.filter((line) => line !== null).sort((a, b) => CLOSED_FIRST.indexOf(a.origin) - CLOSED_FIRST.indexOf(b.origin))[0] ?? null;

export function openDemandLifecycle(runtime: RuntimeStore, deps: DemandLifecycleDeps) {
  const demands: DemandStore = openDemands(runtime);
  const { now } = deps;
  /** The demand the caller named for a turn about to begin. */
  const named = new Map<string, string>();
  /** The demands a turn about to begin was woken for. */
  const waking = new Map<string, readonly string[]>();
  /** The turns that give out what a group was asked, by their conversation, which ends with them. */
  const leading = new Map<string, string>();
  /** It, and those whose words another demand brought to it. */
  const sources = (id: string): Demand[] => { const demand = demands.get(id); return demand ? [demand, ...(up?.quotedIn(demand) ?? [])] : []; };
  /** The conversations its own words were written in, whoever goes on with it there. */
  const writtenIn = (id: string): string[] => [...new Set([...demands.threadsOf(id), ...demands.heardIn(id).filter((thread) => thread !== "")])];
  /** Why a demand is due before its date; a stop of the server forgets it, and the demand is still due. */
  const reasons = new Map<string, WakeReason>();
  /** What was said of a demand while a turn of it ran, which that turn's end keeps to. */
  const declared = new Map<string, Declared>();
  /** Answered in a session of work, by conversation: each waits for the words of the session's state. */
  const answered = new Map<string, Map<string, { run: string; version: number }>>();

  /** Privacy: what fails is logged by its name alone, since a message could carry the request. */
  function attempt<T>(what: string, work: () => T): T | undefined {
    try {
      return runtime.transaction(work);
    } catch (error) {
      deps.log(`demand not written (${what}): ${error instanceof Error ? error.name : "error"}`);
      return undefined;
    }
  }

  const partsOpen = (whole: string): boolean => demands.linksOf(whole).some(({ kind, from, to }) => {
    const part = kind === "part" && to === whole ? demands.get(from) : undefined;
    return part !== undefined && isFollowed(part.status);
  });
  const lastRun = (demand: string): Assignment | undefined => { const run = demands.runsOf(demand).at(-1); return run === undefined ? undefined : runtime.get(run); };
  const runs = (demand: string): boolean => demands.runsOf(demand).some((id) => { const run = runtime.get(id); return run !== undefined && !isTerminal(run); });

  const stoppedByContact = ({ status, reason }: Demand): boolean => status === "stalled" && reason === "asked-to-stop";

  function change(demand: Demand, patch: DemandPatch, kind: DemandEventKind, by: DemandActor = SERVER): Demand {
    if (Object.keys(patch).length === 0) return demand;
    // Security: that its person asked for no more outlives its closing; only taking it up again takes that away.
    const kept: DemandPatch = demand.reason === "asked-to-stop" && patch.status !== undefined && isClosed(patch.status) ? { ...patch, reason: demand.reason } : patch;
    const next = demands.update(demand.id, demand.version, kept, { kind, at: now(), by });
    if (patch.nextCheckAt !== undefined) reasons.delete(demand.id);
    deps.changed?.();
    if (isClosed(next.status) && !isClosed(demand.status)) { declared.delete(next.id); closed(next); }
    // What goes up never takes back what was written here.
    if (up) attempt("raise", () => { up.changed(demand, next); });
    return next;
  }
  const quietUntil = (person: string, at: number): number | null => deps.quietUntil?.(person, at) ?? null;
  const up = deps.raise && createEscalation({
    ...deps.raise, demands, now, quietUntil, rootLine: lineFrom, opened: () => { deps.changed?.(); },
    resume(demand, from) {
      // Security: who asked for no more is never the bot's to do again. What came back closes it.
      if (stoppedByContact(demand)) {
        const patch = from.status === "transferred" ? null : close(demand, "server", from.evidence || from.answer?.text);
        if (patch && !("refused" in patch)) change(demand, patch, "closed");
        return;
      }
      if (demand.status === "authorization") return sooner(demand, "answer");
      change(demand, { ...takeUp(), nextCheckAt: now() }, "updated");
      reasons.set(demand.id, "answer");
    },
    stall: (demand) => { change(demand, { status: "stalled", reason: demand.reason ?? "no-answer", nextCheckAt: null }, "stalled"); },
    cancel: (demand) => { change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled"); },
  });

  const askAgain = (demand: Demand, at = now()): { at: number } | "stop" => nextAsk(demand, {
    ...(deps.followUps?.(demand.owner!) ?? USUAL_FOLLOW_UPS), quietUntil: (time) => quietUntil(demand.person!, time),
  }, at);
  /** The same patch, looked at again when the next question is due. A date the bot gave stands, and clock.ts asks no sooner than this. */
  function spaced(demand: Demand, patch: DemandPatch): DemandPatch {
    const next = { ...demand, ...patch, updatedAt: now() };
    if (patch.nextCheckAt == null || next.owes !== "person" || next.owner === null) return patch;
    const again = askAgain(next);
    return again === "stop" ? patch : { ...patch, nextCheckAt: again.at };
  }
  /** The person is there: what else they were asked in this conversation starts its count over. */
  function heard(thread: string, person: string, except?: string): void {
    for (const demand of demands.openIn(thread)) {
      if (demand.id === except || demand.raised || demand.asked === 0 || !isFollowed(demand.status) || demand.owes !== "person" || demand.person !== person || runs(demand.id)) continue;
      change(demand, spaced(demand, { asked: 0, askedAt: now(), nextCheckAt: now() + DEFAULT_CHECK_MS }), "updated");
    }
  }

  function sooner(demand: Demand, why: WakeReason): void {
    change(demand, { nextCheckAt: now() }, "updated");
    reasons.set(demand.id, why);
  }
  /** The turn it was last woken for left it as it was. */
  const unchangedSinceWoken = (id: string): boolean => demands.events(id).findLast(({ kind }) => kind !== "linked")?.kind === "woken";
  /** Something it cannot go on without is open: what it depends on, or a part of it that is still followed. `raised`: also
   * what went up for it, which work that ended needs no more unless its bot said that it still waits. */
  const blocked = ({ id, status }: Demand, raised = true): boolean => partsOpen(id) || demands.linksOf(id).some(({ kind, from, to }) => {
    const other = kind === "depends" && from === id ? demands.get(to) : undefined;
    // Only its own person gives the yes, so they are asked for it whoever else was told.
    return other !== undefined && !isClosed(other.status) && (!other.raised || (raised && status !== "authorization"));
  });

  /** What waited for it is looked at again, at once when no execution of its own will do so. */
  function closed(demand: Demand): void {
    const links = demands.linksOf(demand.id), waiting = new Set(links.flatMap(({ from, to }) => [from, to]));
    const every = [...waiting].flatMap((id) => demands.linksOf(id));
    for (const { id } of onClosed(demand, every, (one) => { const found = demands.get(one); return found !== undefined && !isClosed(found.status); })) {
      const next = demands.get(id)!;
      if (next.status === "waiting" && next.reason === "depends" && !runs(id)) sooner(next, "dependency");
    }
    const threads = new Set(demands.runsOf(demand.id).flatMap((id) => { const run = runtime.get(id); return run ? [threadOf(run)] : []; }));
    // The registry of lines is another file, so it is told once this one is written.
    queueMicrotask(() => { for (const thread of threads) endSession(thread, demand); });
  }
  /** The conversation is a session of work of what it is owed in: its line's, or one opened for its run alone. */
  const inSession = ({ owner, person, run }: Demand, thread: string): boolean => run?.thread === thread || deps.lineOf({ bot: owner!, thread, person })?.session === true;
  function endSession(thread: string, demand: Demand): void {
    try {
      if (demand.owner !== null && demands.openIn(thread).length === 0 && inSession(demand, thread)) deps.sessionDone(thread, demand.status === "cancelled" ? "cancelled" : "done");
    } catch (error) { deps.log(`session not ended: ${error instanceof Error ? error.name : "error"}`); }
  }

  const bot = (run: Assignment): DemandActor => ({ kind: "bot", ref: run.assignee.botId });
  const takeUp = (): DemandPatch => ({ status: "active", owes: "bot", reason: null, asked: 0, askedAt: null, idleWakes: 0, nextCheckAt: now() + DEFAULT_CHECK_MS });

  /** The open demand this root goes on with: the one its caller named, its goal's, the same request or run tried again, what
   * the subject of a channel waits for from outside, or the question the person now answers, whoever asked for the work.
   * An open card keeps its own execution, so it is no question a new line answers. What came up from another bot is answered
   * only when the bot says so (join): its person writes there of other things too. */
  function continues(root: Assignment, title: string, requester: DemandRequester, by: DemandRun | undefined): Demand | undefined {
    const wanted = named.get(root.id);
    if (wanted !== undefined) {
      const demand = demands.get(wanted);
      if (demand && !isClosed(demand.status) && !stoppedByContact(demand) && demand.owner === root.assignee.botId) return demand;
    }
    // Security: no execution goes on with what is owed to who asked for no more.
    const open = demands.openIn(threadOf(root)).filter((d) => !stoppedByContact(d));
    if (root.goalRunId !== undefined) return open.find(({ id }) => lastRun(id)?.goalRunId === root.goalRunId);
    const free = open.filter((d) => d.owner === root.assignee.botId && !runs(d.id));
    if (by) return free.find((d) => d.run?.id === by.id) ?? free.find((d) => requester.kind === "channel" && same(d.requester, requester) && d.status === "waiting" && d.owes === "outside");
    return free.find((d) => !d.raised && (same(d.requester, requester) || (d.run !== undefined && requester.kind === "person" && d.person === requester.ref))
      && ((d.reason === "failure" && d.title === title) || (requester.kind === "person" && d.owes === "person" && (d.reason === "question" || d.reason === "no-answer" || d.status === "authorization"))));
  }

  /** Undefined when this execution's tree has no demand to say it. */
  function rootLineOf(run: string): RootLine | null | undefined {
    const from = demands.demandsOfRun(runtime.get(run)?.rootId ?? run);
    return from.length ? mostClosed(from.map(lineFrom)) : undefined;
  }
  /** A woken turn's tree begins where the bot works, so the demand it was woken for says where the work came from. */
  function cameBy(run: Assignment, above: readonly Demand[]): RootLine | null {
    const said = rootLineOf(run.rootId);
    if (said !== undefined) return above.length ? mostClosed([said, ...above.map(lineFrom)]) : said;
    if (above.length) return mostClosed(above.map(lineFrom));
    const root = run.rootId === run.id ? run : runtime.get(run.rootId);
    return root ? deps.rootLine(threadOf(root)) : { origin: "contact", id: null };
  }

  function begin(run: Assignment): void {
    const { botId, destination: { threadId: thread, groupId: room } } = run.assignee;
    const woken = waking.get(run.id);
    if (woken) {
      for (const id of woken) {
        const demand = demands.get(id);
        // Whoever leads a group gives it out and does not work on it: their turn is none of its executions.
        if (demand?.status === "unassigned") { leading.set(run.id, thread); change(demand, { nextCheckAt: now() + DEFAULT_CHECK_MS }, "woken"); continue; }
        if (!demand || !isFollowed(demand.status) || demand.owner !== botId || runs(id)) continue;
        demands.addRun(id, run.id, thread, true);
        change(demand, { idleWakes: demand.idleWakes + 1, nextCheckAt: now() + DEFAULT_CHECK_MS }, "woken");
      }
      return;
    }
    const above = run.parentId === undefined ? [] : demands.demandsOfRun(run.parentId), parent = above.at(-1);
    const who = run.parentId === undefined ? deps.who(run) : { person: parent?.person ?? null };
    if (!who || isTerminal(run)) return;
    const { person, automation }: { person: string | null; automation?: string } = who;
    const line = deps.lineOf({ bot: botId, thread, person, ...(room === undefined ? {} : { room }) });
    if (!line) return;
    const requester: DemandRequester = run.parentId !== undefined ? { kind: "bot", ref: run.requester.botId ?? botId }
      : run.origin.kind === "person" && person !== null ? { kind: "person", ref: person }
      : line.session ? { kind: "channel", ref: line.id }
      : automation !== undefined ? { kind: "routine", ref: automation }
      : run.origin.kind === "routine" ? { kind: "routine", ref: run.origin.ref ?? thread }
      : { kind: "outside", ref: run.origin.ref ?? thread };
    const quote = run.parentId === undefined && run.origin.kind === "person" ? run.origin.quote ?? "" : "";
    const by = run.parentId === undefined ? deps.automations?.beginning(thread, automation, run.origin) ?? undefined : undefined;
    const title = shown((by?.title || quote || run.brief).replace(/\s+/gu, " ").trim(), DEMAND_LIMITS.title);
    const going = run.parentId === undefined ? continues(run, title, requester, by?.run) : undefined;
    if (requester.kind === "person") heard(thread, requester.ref, going?.id);
    if (going) {
      const cut = by && by.run.id === going.run?.id ? lastRun(going.id) : undefined, said = cut?.status === "cancelled" ? saidBeforeCut(going, cut) : undefined;
      demands.addRun(going.id, run.id, thread);
      if (said) { declared.set(going.id, said); return; }
      // A failure stays the reason while it is tried again, so the next one in a row stalls it.
      const next = by && by.run.id !== going.run?.id ? { run: { ...by.run, ...(going.run?.unconfirmed ? { unconfirmed: true as const } : {}) } } : {};
      if (going.status !== "active") change(going, { ...takeUp(), ...next }, going.owes === "person" && requester.kind === "person" ? "answered" : "updated", requester.kind === "person" ? { kind: "person", ref: requester.ref } : SERVER);
      return;
    }
    const from = requester.kind === "channel" ? deps.passedFrom?.(thread) ?? null : null, before = from === null ? [] : demands.passedOnIn(from);
    const dates = before.flatMap(({ dueAt }) => dueAt ?? []), most = before.reduce<Demand | null>((one, next) => (one === null || next.asked > one.asked ? next : one), null);
    const demand = demands.insert({
      line: line.id, owner: botId, unit: null, requester, origin: run.origin.quote === undefined ? run.origin : { ...run.origin, quote: shown(run.origin.quote, DEMAND_LIMITS.quote) },
      rootLine: cameBy(run, above), ...(by ? { run: by.run } : {}), owes: "bot", person, title, need: "", label: clip(line.label, DEMAND_LIMITS.label), status: "active", reason: null, urgent: before.some(({ urgent }) => urgent), dueAt: dates.length ? Math.min(...dates) : null,
      nextCheckAt: now() + DEFAULT_CHECK_MS, asked: most?.asked ?? 0, askedAt: most?.askedAt ?? null, idleWakes: 0, quote: shown(quote, DEMAND_LIMITS.quote), evidence: "",
    }, { kind: "opened", at: now(), by: requester.kind === "person" || requester.kind === "bot" ? { kind: requester.kind, ref: requester.ref } : SERVER });
    demands.addRun(demand.id, run.id, thread);
    for (const { id } of before) demands.link(demand.id, id, "continues", { kind: "linked", at: now(), by: SERVER });
    deps.changed?.();
    // A turn woken for several says not which one this is for, so each step the bot owes waits for it.
    const owed = above.filter((one) => one.status === "active");
    for (const whole of owed.length ? owed : above.slice(-1)) demands.link(demand.id, whole.id, run.reply === "none" ? "related" : "part", { kind: "linked", at: now(), by: requester.kind === "bot" ? { kind: "bot", ref: requester.ref } : SERVER });
  }

  function ended(demand: Demand, run: Assignment, how: TurnEnd): void {
    const word = declared.get(demand.id), end = word ? { ...how, declared: word } : how;
    if (isTerminal(run)) declared.delete(demand.id);
    // Someone changed it while this turn ran, so it is looked at again and not settled by an answer that did not know.
    if (end.kind === "answered" && demand.status === "active" && reasons.has(demand.id)) return;
    const turn = (word || unchangedSinceWoken(demand.id) ? afterWake : afterTurn)(demand, end, now()), decided = end.kind === "failed" || word ? turn : spaced(demand, turn);
    // What came back to a resource bot is kept: the bot that waits for it is told in those words (toldFromAbove).
    const told: DemandPatch = demand.answer !== undefined && !demand.raised && end.kind !== "failed" && Object.keys(decided).length ? { ...decided, answer: undefined } : decided;
    // What already stands as it was said is not written again: it can still be undone.
    const patch = word && (Object.keys(told) as (keyof DemandPatch)[]).every((key) => told[key] === demand[key]) ? {} : told;
    const kind: DemandEventKind = patch.status === undefined ? "updated" : isClosed(patch.status) ? "closed" : patch.status === "stalled" ? "stalled" : end.kind === "asked" ? "asked" : "updated";
    change(demand, patch, kind, kind === "asked" ? bot(run) : SERVER);
  }

  /** The server ended the automation's run, and with it the turn. One a person wrote, or the server woke the bot with, is no turn of that run. */
  const endedWithRun = (demand: Demand, run: Assignment): boolean => demand.run !== undefined && run.origin.kind !== "person" && !demands.woke(run.id)
    && deps.automations?.endedByServer(threadOf(run), demand.run.id) === true;

  function finished(demand: Demand, run: Assignment): void {
    const thread = threadOf(run);
    if (run.status === "completed") {
      const word = declared.get(demand.id);
      if (blocked(demand, word !== undefined) && (word?.owes ?? "bot") === "bot") return ended(demand, run, { kind: "handed-on" });
      // The resource bot was woken to ask its person: what it said there is the question, unless they had answered or the bot said how it stands.
      if (demand.raised && !demand.answer && !declared.has(demand.id) && demand.status === "active" && demands.woke(run.id)) return ended(demand, run, { kind: "asked" });
      if (demand.status !== "active" || !(demand.run || inSession(demand, thread))) return ended(demand, run, { kind: "answered" });
      const waiting = answered.get(thread) ?? new Map<string, { run: string; version: number }>();
      waiting.set(demand.id, { run: run.id, version: demand.version });
      answered.set(thread, waiting);
      setImmediate(() => {
        try { if (!deps.words.writing(thread)) settle(thread); } catch (error) { deps.log(`demand not settled: ${error instanceof Error ? error.name : "error"}`); }
      });
      return;
    }
    const parent = run.parentId === undefined ? undefined : runtime.get(run.parentId);
    if (run.status === "cancelled" && stoppedByPerson({ ...run, status: run.status }, parent, (id) => runtime.get(id)) && !endedWithRun(demand, run)) {
      // A turn nobody asked for was stopped, not what is owed.
      if (unchangedSinceWoken(demand.id)) return;
      change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled", demand.person === null ? SERVER : { kind: "person", ref: demand.person });
      return;
    }
    // The automation's run starts over in a turn of its own, which goes on from what this one said (begin).
    if (run.status === "cancelled" && saidBeforeCut(demand, run)) return;
    // A wait nobody answered in time, or whose card went, ends the execution and not what is owed.
    if (run.outcome === "expired" || (run.status === "cancelled" && demand.status !== "active")) return;
    ended(demand, run, { kind: "failed" });
  }

  function moved(run: Assignment, kind: EventKind): void {
    const led = isTerminal(run) ? leading.get(run.id) : undefined;
    if (led !== undefined) { leading.delete(run.id); queueMicrotask(() => { try { deps.sessionDone(led, "done"); } catch (error) { deps.log(`session not ended: ${error instanceof Error ? error.name : "error"}`); } }); }
    for (const demand of demands.demandsOfRun(run.id)) if (!isClosed(demand.status)) moveOne(demand, run, kind);
  }
  /** A restart cut this turn after its bot said how the demand stands, or it was left to its person, and nothing came since:
   * the turn that runs again keeps to that, unless it says otherwise. */
  function saidBeforeCut(demand: Demand, { id, status, restart, createdAt, assignee }: Assignment): Declared | undefined {
    // One cancelled keeps no mark of the restart, only what happened to it.
    const cut = restart === "rerun" || (status === "cancelled" && runtime.events(id).findLast(({ kind }) => kind === "started" || kind === "restart_reconciled")?.kind === "restart_reconciled");
    const last = cut ? demands.events(demand.id).findLast(({ kind }) => kind !== "linked") : undefined;
    if (!last || last.at < createdAt || !(last.kind === "asked" || (last.kind === "updated" && last.by.kind === "bot" && last.by.ref === assignee.botId))) return undefined;
    const counted = demand.owes === "person" && demand.askedAt !== null && demand.askedAt >= createdAt;
    return { owes: demand.owes, ...(demand.nextCheckAt === null ? {} : { checkAt: demand.nextCheckAt }), ...(counted ? { counted } : {}) };
  }
  function moveOne(demand: Demand, run: Assignment, kind: EventKind): void {
    if (kind === "answered") {
      if (stoppedByContact(demand)) return;
      const { answeredBy } = run;
      declared.delete(demand.id);
      change(demand, takeUp(), "answered", !answeredBy && demand.person !== null ? { kind: "person", ref: demand.person } : answeredBy?.kind === "bot" ? { kind: "bot", ref: answeredBy.botId } : SERVER);
    } else if (kind === "started") {
      const said = saidBeforeCut(demand, run);
      if (said) { declared.set(demand.id, said); return; }
      // A wake begins its own turn: whoever owed the step still does.
      if (demand.status === "waiting" && !unchangedSinceWoken(demand.id)) change(demand, takeUp(), "updated");
    } else if (run.goalRunId !== undefined) return; // its goal ends it (goalEnded)
    else if (kind === "parked") ended(demand, run, { kind: run.decide ? "handed-on" : "asked" });
    else if (kind === "waiting") { if (partsOpen(demand.id)) ended(demand, run, { kind: "handed-on" }); }
    else if (kind === "settled" || kind === "refused" || kind === "cancelled") finished(demand, run);
  }

  /** The words of a session's state are written, or none were to be. */
  function settle(thread: string): void {
    const waiting = answered.get(thread);
    if (!waiting) return;
    answered.delete(thread);
    attempt("settle", () => {
      for (const [id, { run, version }] of waiting) {
        const demand = demands.get(id), done = runtime.get(run);
        // Another turn of it began, or the end of this one was undone.
        if (!demand || demand.version !== version || !done || !isTerminal(done) || runs(id)) continue;
        const asks = demand.run !== undefined && deps.automations?.waitsForYes(thread, demand.run.id) === true;
        ended(demand, done, asks ? { kind: "refused" } : { kind: "answered", pending: inSession(demand, thread) && deps.words.pending(thread) });
      }
    });
  }

  const liveRuns = (demand: string): Assignment[] => demands.runsOf(demand).flatMap((id) => { const run = runtime.get(id); return run && !isTerminal(run) ? [run] : []; });
  /** Security: a title a bot wrote stands for nobody's words, so work with none of theirs counts as from outside. */
  const originOf = ({ origin }: Assignment): Origin => (origin.kind === "person" && !origin.quote ? { kind: "outside", source: "peer" } : origin);

  return {
    demands,
    rootLineOf,
    /** For commands.ts alone, which says who may. Throws what the store does. */
    write: {
      together: <T>(work: () => T): T => runtime.transaction(work),
      change(demand: Demand, patch: DemandPatch, kind: DemandEventKind, by: DemandActor, why?: WakeReason): Demand {
        const next = change(demand, patch, kind, by);
        if (why) reasons.set(demand.id, why);
        return next;
      },
      make(input: NewDemand, by: DemandActor): Demand {
        const made = demands.insert(input, { kind: "opened", at: now(), by });
        deps.changed?.();
        return made;
      },
      /** What this conversation read may be in its words, so where the demand goes on takes that in (host/demand-wakes.ts). */
      saidIn(demand: string, thread: string): void { if (!demands.threadsOf(demand).includes(thread)) demands.addRun(demand, `made:${thread}`, thread); },
      told: (): void => { deps.changed?.(); },
      /** Someone said how it stands while a turn of it runs. `counted`: with the question that turn leaves its person. */
      declare({ id, owes, nextCheckAt }: Demand, counted = declared.get(id)?.counted === true): void { if (runs(id)) declared.set(id, { owes, ...(nextCheckAt === null ? {} : { checkAt: nextCheckAt }), ...(counted ? { counted } : {}) }); },
      /** The turn in this conversation goes on with that demand, and what it opened for itself was the same one. */
      join(thread: string, to: Demand): Demand | "nothing" | "working" | "not-yours" {
        const opened = runtime.all({ nonTerminal: true, assigneeThreadId: thread }).filter(({ status, assignee }) => status === "running" && assignee.botId === to.owner)
          .flatMap((run) => demands.demandsOfRun(run.id).map((demand) => ({ run, demand }))).filter(({ demand }) => !isClosed(demand.status));
        if (opened.some(({ demand }) => demand.id === to.id)) return to;
        const own = opened.find(({ run, demand }) => demand.owner === to.owner && demands.runsOf(demand.id)[0] === run.id && !demands.woke(run.id));
        if (!own) return "nothing";
        if (runs(to.id)) return "working";
        const { run, demand: made } = own, { requester } = made, person = requester.kind === "person" ? requester.ref : null;
        // Security: the older one's turns act as it came, so it takes in nothing that came by a more closed way than it did.
        if ((to.origin.kind === "person" && made.origin.kind !== "person") || mostClosed([lineFrom(to), lineFrom(made)])?.origin !== lineFrom(to)?.origin) return "not-yours";
        if (to.owes === "person" && person !== to.person) return "not-yours";
        demands.addRun(to.id, run.id, thread);
        for (const link of demands.linksOf(made.id)) if (link.kind === "part" && link.to === made.id && link.from !== to.id) {
          demands.unlink(link, { kind: "linked", at: now(), by: SERVER });
          demands.link(link.from, to.id, "part", { kind: "linked", at: now(), by: SERVER });
        }
        const unconfirmed = made.run?.unconfirmed && !to.run?.unconfirmed ? { run: { ...(to.run ?? made.run), unconfirmed: true as const } } : {};
        const next = change(to, { ...takeUp(), ...unconfirmed, ...(to.raised && person !== null && made.quote ? { answer: { by: "person" as const, text: made.quote } } : {}) }, person !== null ? "answered" : "updated", person !== null ? { kind: "person", ref: person } : bot(run));
        change(demands.get(made.id)!, { status: "done", reason: null, nextCheckAt: null }, "closed", bot(run));
        return next;
      },
    },
    working: runs,
    /** The turns that go on for this demand and for no other open one. */
    onlyFor: (demand: string): { bot: string; thread: string }[] => liveRuns(demand).filter(({ id }) => demands.demandsOfRun(id).every((one) => one.id === demand || isClosed(one.status)))
      .map((run) => ({ bot: run.assignee.botId, thread: threadOf(run) })),
    /** Where the work of the turn that goes on in this conversation came from; null when none does. */
    cameFrom(thread: string): Pick<NewDemand, "origin" | "rootLine" | "run" | "automation"> | null {
      const live = runtime.all({ nonTerminal: true, assigneeThreadId: thread }).filter(({ status }) => status === "running");
      if (!live.length) return null;
      const origins = live.map((run) => originOf(runtime.get(run.rootId) ?? run)), first = (["outside", "routine", "person"] as const).flatMap((kind) => origins.filter((one) => one.kind === kind))[0]!;
      const [automation, ...others] = live.map((run) => deps.who(run)?.automation);
      return { ...(automation !== undefined && others.every((one) => one === automation) ? { automation } : {}), origin: first.quote === undefined ? first : { ...first, quote: shown(first.quote, DEMAND_LIMITS.quote) }, rootLine: mostClosed(live.map((run) => cameBy(run, demands.demandsOfRun(run.id)))),
        // Security: words nobody confirmed stay so in what a turn makes of them. The id is no run's, so none goes on with it.
        ...(live.some((run) => [run.id, run.rootId].some((id) => deps.handedByMessenger?.(id) || demands.demandsOfRun(id).some((one) => one.run?.unconfirmed))) ? { run: { id: `made:${live[0]!.id}`, unconfirmed: true as const } } : {}) };
    },
    /** The same store, with each execution's demand in its own write. */
    watch(store: RuntimeStore): RuntimeStore {
      return {
        ...store,
        insert(run, event) {
          store.transaction(() => { store.insert(run, event); attempt("open", () => { begin(run); }); });
          named.delete(run.id);
          waking.delete(run.id);
        },
        update(run, event) {
          if (!event) return store.update(run);
          store.transaction(() => { store.update(run, event); attempt(event.kind, () => { moved(run, event.kind); }); });
        },
      };
    },
    /** The turn about to begin with this id goes on with that demand. */
    goesOn(run: string, demand: string): void { named.set(run, demand); },
    /** The turn about to begin with this id is the one the server woke the bot for these with. */
    wakes(run: string, ids: readonly string[]): void { waking.set(run, ids); },
    /** Its next check is now: what it waited for came, or someone changed it. */
    wakeNow(id: string, why: WakeReason): void {
      attempt("wake", () => { const demand = demands.get(id); if (demand && isFollowed(demand.status)) sooner(demand, why); });
    },
    why: (id: string): WakeReason | undefined => reasons.get(id),
    /** An early wake is for what came, whatever else it waits for. */
    free: (demand: Demand): boolean => !runs(demand.id) && (reasons.has(demand.id) || !blocked(demand)),
    /** A person wrote into the turn that goes on: the question it was woken with has its answer. */
    personWrote(thread: string, person: string): void {
      const live = runtime.all({ nonTerminal: true, assigneeThreadId: thread }).filter(({ status }) => status === "running");
      const asked = live.flatMap(({ id }) => demands.demandsOfRun(id)).findLast((d) => d.status === "waiting" && !d.raised && d.owes === "person" && d.reason === "question" && d.person === person);
      if (asked) declared.delete(asked.id);
      attempt("answer", () => {
        if (asked) change(asked, takeUp(), "answered", { kind: "person", ref: person });
        heard(thread, person);
      });
    },
    /** Those of a turn that an action of it may be for: the turn does not say which, so each the bot owes, or all. */
    owed(ids: readonly string[]): string[] {
      const active = ids.filter((id) => demands.get(id)?.status === "active");
      return active.length ? active : [...ids];
    },
    /** Something of theirs waits for this person's yes. */
    askedYes(ids: readonly string[], person: string): void {
      attempt("ask", () => {
        for (const id of ids) {
          const demand = demands.get(id);
          if (demand && demand.owner !== null && !isClosed(demand.status)) change(demand, spaced(demand, { ...afterTurn({ ...demand, person }, { kind: "refused" }, now()), person }), "updated");
        }
      });
    },
    /** It goes on only once its person writes there. */
    needsPerson(ids: readonly string[]): void {
      attempt("ask", () => {
        for (const id of ids) { const demand = demands.get(id); if (demand && isFollowed(demand.status)) change(demand, spaced(demand, afterTurn(demand, { kind: "asked" }, now())), "asked", SERVER); }
      });
    },
    /** Whether the person may be reminded of this execution, which waits for them and keeps its demand from waking: the
     * reminder is then its next question (host/ask-cards.ts). Work with no demand is always reminded of. */
    reminds(run: string): boolean {
      const asked = demands.demandsOfRun(run).filter(({ status, owes, person, owner }) => isFollowed(status) && owes === "person" && person !== null && owner !== null);
      const left = asked.filter((demand) => demand.asked < (deps.followUps?.(demand.owner!) ?? USUAL_FOLLOW_UPS).max);
      if (asked.length && !left.length) return false;
      attempt("remind", () => { for (const demand of left) change(demand, spaced(demand, { asked: demand.asked + 1, askedAt: now(), nextCheckAt: now() }), "asked", SERVER); });
      return true;
    },
    /** The yes or the no came: the bot goes on now, with it or without. */
    authorized(ids: readonly string[], person: string): void {
      attempt("authorize", () => {
        for (const id of ids) {
          const demand = demands.get(id);
          if (!demand || demand.owner === null || isClosed(demand.status) || stoppedByContact(demand)) continue;
          change(demand, { ...takeUp(), nextCheckAt: now() }, "authorized", { kind: "person", ref: person });
          reasons.set(id, "authorized");
        }
      });
    },
    /** When the person who owes the step is asked again, or that they are not. */
    nextAsk: askAgain,
    postpone(demand: Demand, at: number): void { attempt("postpone", () => { change(demand, { nextCheckAt: at }, "updated"); }); },
    /** What came back from the resource bot and this one was not woken with yet, in the words of whoever answered. */
    toldFromAbove(id: string): string[] {
      const woken = demands.events(id).findLast(({ kind }) => kind === "woken")?.at ?? 0;
      return (up?.childrenOf(id) ?? []).flatMap((child) => {
        if (!isClosed(child.status) || child.status === "cancelled" || woken >= child.closedAt!) return [];
        return [child.answer?.text, child.evidence].filter((words) => words !== undefined && words !== "") as string[];
      });
    },
    /** The conversations its words were written in, also those another demand brought to it. Security: whoever is told of it
     * has read what was read in them. */
    wordsFrom: (id: string): string[] => [...new Set(sources(id).flatMap((one) => writtenIn(one.id)))],
    /** Security: what they had read cannot be told of one of them, so whoever is told of it counts as having read outside
     * content. Asked at each use, so a stop of the server between the two leaves nothing unmarked. */
    wordsLost: (id: string): boolean => sources(id).some((one) => [...demands.heardIn(one.id), ...demands.threadsOf(one.id)].some((thread) => thread === "" || deps.conversationLost(thread, one.createdAt))),
    writtenIn,
    halt(demand: Demand, reason: DemandReason): void { attempt("halt", () => { change(demand, { status: "stalled", reason, nextCheckAt: null }, "stalled"); }); },
    /** The server never got to start their turn. */
    wakeFailed(ids: readonly string[]): void {
      attempt("refused", () => {
        for (const id of ids) {
          const demand = demands.get(id);
          if (!demand || !isFollowed(demand.status)) continue;
          const patch = afterTurn(demand, { kind: "failed" }, now());
          change(demand, patch, patch.status === "stalled" ? "stalled" : "updated");
        }
      });
    },
    /** The demands of the turns running in this conversation. */
    demandsOfTurn: (thread: string): string[] => [...new Set(runtime.all({ nonTerminal: true, assigneeThreadId: thread })
      .filter(({ status }) => status === "running").flatMap(({ id }) => demands.demandsOfRun(id).map((demand) => demand.id)))],
    /** The last execution begun in this conversation: when, and whether the server woke the bot for it. */
    lastBegun(thread: string): { at: number; woke: boolean } | null {
      const run = runtime.all({ assigneeThreadId: thread }).at(-1);
      return run ? { at: run.createdAt, woke: demands.woke(run.id) } : null;
    },
    /** Those of the last execution begun in this conversation by then, ended or not. */
    demandsAt(thread: string, at: number): Demand[] {
      const run = runtime.all({ assigneeThreadId: thread }).filter(({ createdAt }) => createdAt <= at).at(-1);
      return run ? demands.demandsOfRun(run.id) : [];
    },
    wordsWritten: settle,
    goalEnded(thread: string, goalRunId: string, status: GoalEnd): void {
      if (status === "paused") return;
      attempt("goal", () => {
        const demand = demands.openIn(thread).find(({ id }) => lastRun(id)?.goalRunId === goalRunId), run = demand && lastRun(demand.id);
        if (!demand || !run) return;
        if (status === "stopped" && endedWithRun(demand, run)) { if (demand.status === "active") ended(demand, run, { kind: "failed" }); }
        else if (status === "stopped") change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled", demand.person === null ? SERVER : { kind: "person", ref: demand.person });
        else ended(demand, run, { kind: status === "needs-input" ? "asked" : status !== "completed" ? "failed" : blocked(demand, false) ? "handed-on" : "answered" });
      });
    },
    /** The contact of this conversation asked for no more messages. What the bot owes them stops for whoever answers for
     * it to settle by another way, and is tried no more. `ends`: the session ends for it, so the rest is cancelled.
     * Throws when it cannot be written: the session is not ended over what was not marked. */
    askedToStop(thread: string, ends: boolean): void {
      runtime.transaction(() => {
        for (const demand of demands.openIn(thread)) {
          if (stoppedByContact(demand)) continue;
          const owed = demand.owes === "bot", patch = { status: owed ? "stalled" : "cancelled", reason: "asked-to-stop", nextCheckAt: null } as const;
          if (owed || ends) change(demand, patch, patch.status);
        }
      });
    },
    /** Someone cancelled this session of work: nothing is owed in it any more. `person` null: the server ends it, as for
     * who asked for no more, whose stopped demand stays for someone to settle. */
    sessionCancelled(thread: string, person: string | null): void {
      attempt("cancel", () => {
        for (const demand of demands.openIn(thread)) if (person !== null || !stoppedByContact(demand)) change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled", person === null ? SERVER : { kind: "person", ref: person });
      });
    },
    /** Another bot has this conversation now. What waits for work handed on goes on here until its result. */
    sessionPassed(thread: string, by: DemandActor): void {
      attempt("pass", () => {
        for (const demand of demands.openIn(thread)) if (!blocked(demand)) change(demand, { status: "transferred", reason: null, nextCheckAt: null }, "transferred", by);
      });
    },
    /** A person stopped the run while no turn of it went on: with one, the turn's own end says so. */
    runChanged(run: RoutineRun): void {
      const stopped = deps.automations?.stoppedByPerson(run);
      if (stopped) attempt("stop", () => {
        for (const demand of demands.openIn(stopped.thread)) if (demand.run?.id === stopped.key && !runs(demand.id)) change(demand, { status: "cancelled", reason: null, nextCheckAt: null }, "cancelled", demand.person === null ? SERVER : { kind: "person", ref: demand.person });
      });
    },
    /** The channel's flow ended the subject of this conversation. `event`: its type, as the flow names it. */
    subjectClosed(thread: string, event: string): void {
      attempt("subject", () => {
        for (const demand of demands.openIn(thread)) { const patch = close(demand, "server", event); if (!("refused" in patch)) change(demand, patch, "closed"); }
      });
    },
    /** Before these conversations are deleted. Throws when it cannot: they are not deleted then. */
    forgetThreads(threads: readonly string[]): void {
      let gone = 0;
      for (const thread of threads) { answered.delete(thread); gone += demands.forgetThread(thread); }
      if (gone > 0) up?.forgotten();
    },
    threadGone(thread: string): void { answered.delete(thread); attempt("forget", () => { if (demands.forgetThread(thread) > 0) up?.forgotten(); }); },
    botGone(botId: string): void { attempt("forget", () => { if (demands.forgetBot(botId) > 0) up?.forgotten(); }); },
  };
}

export type DemandLifecycle = ReturnType<typeof openDemandLifecycle>;
