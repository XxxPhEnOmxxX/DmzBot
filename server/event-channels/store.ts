// Where the event channels live, and the only way in. An event's decision, the state of its subject, its batch and its
// line in the log are one transaction, so a crash leaves all of them or none.
import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { DEFAULT_IDLE_HOURS, type IdleHours } from "../../shared/idle-hours.ts";
import type { RoutineScriptJson } from "../../shared/routines.ts";
import type { ChannelIgnoredGroup, ChannelIgnoredWhy, ChannelTrailPage, ChannelView } from "../../shared/event-channel-view.ts";
import type { OnBusy } from "../work-lines/busy-line.ts";
import type { LineOrigin, NamedKey } from "../work-lines/lines.ts";
import { assigning, type ChannelGroups, type Joined } from "./assign.ts";
import { batchRows, type Added, type BatchEvent, type MissedCount, type ReadyBatch, type RunFinish, type RunState } from "./batches.ts";
import { type Channel, channelRows, type ChannelState, type NewRevision, refuse, type SecretKind } from "./channels.ts";
import { conversationRows, type SubjectConversations } from "./conversations.ts";
import { openChannelsDb } from "./db.ts";
import { DEFAULT_PER_DAY } from "./diff.ts";
import { decide, type Decision, type Known, type Outcome } from "./engine.ts";
import { type Done, type Inside, insideNotice, signalDoor } from "./emit.ts";
import { memberRows } from "./member-rows.ts";
import { noticeFields } from "./notice-fields.ts";
import { pollBasis, type Polled } from "./poll-diff.ts";
import { pollRows } from "./poll-rows.ts";
import type { PollFailure } from "./poll-failed.ts";
import { type CursorAs, startCursor } from "./poll-since.ts";
import { ignoredRows } from "./ignored.ts";
import { type FullWhy, receiptRows } from "./receipts.ts";
import { type ChannelRequest, requestRows } from "./request-rows.ts";
import type { HeaderReader } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { insideLimit, subjectLimit } from "./subject-limit.ts";
import { DEFAULT_DISTRIBUTE, DEFAULT_MAX_WAITING, DEFAULT_PER_MINUTE, DEFAULT_TELL_AFTER_MINUTES } from "./registry/nodes/wake.ts";
import { findEntry } from "./registry/schema.ts";
import { joinSamples, MAX_SAMPLE_EVENTS, type Sample, sampleOf } from "./sample.ts";
import { createSeal, readSeal, type Seal } from "./seal.ts";
import { type OpenQuestion, questionRows, type SubjectQuestions } from "./questions.ts";
import type { Emitted, Signal } from "./signal-contract.ts";
import { takenType } from "./source-fields.ts";
import { keeps, type SubjectOwner, type SubjectRules, subjectRows, type ConversationUse } from "./subjects.ts";
import { type TrailLine, trailRows } from "./trail.ts";
import { userErrorThrown } from "../user-errors.ts";

export { CHANNELS_DB_FILE } from "./db.ts";
export type { BatchEvent, Channel, ChannelGroups, Joined, ChannelState, NewRevision, ReadyBatch, TrailLine };

const HOUR = 3_600_000;
const KEEP_MS = 90 * 24 * HOUR;
/** A bot is also busy with what is not a channel's, which nothing here hears the end of. */
const LOOK_FOR_BOT_MS = 15_000;
/** What a channel nobody turned on was sent is not kept without an owner. Counted from the first event of each type. */
export const SAMPLE_KEEP_MS = 24 * HOUR;
/** After a failed round, doubled with each one more in a row. */
export const POLL_FIRST_RETRY_MS = HOUR / 4;
export const POLL_LAST_RETRY_MS = 4 * HOUR;
/** In a row: with the waits above, close to three days, so a system down for a weekend is still asked. */
export const MAX_POLL_FAILURES = 20;
/** In a row: the system refuses what the channel proves itself with, and asking on may lock the account there. */
export const MAX_POLL_DENIALS = 3;
/** The failure in a row its owner is told of, besides the pause: a short stop of the system bothers nobody. */
export const POLL_TELL_AT = 4;
/** A part of a reading ends at whichever comes first. */
export const POLL_PART_ITEMS = 50;
const POLL_PART_MS = 5;
const IGNORED_KEPT = new Set<string | null>(["other-type", "no-items", "no-case", "no-link", "no-destination"] satisfies ChannelIgnoredWhy[]);
const POLL_FAILING = "poll-failing";
const MAX_CALL_SECRET = 4_096;
const KEY_LOST = "key-lost";

export interface Applied {
  /** What each outcome came to, in the decision's order. */
  results: { effect: TrailLine["effect"]; why: string | null }[];
  /** Queued runs that must not start: their subject was silenced or closed, or goes to another destination now. */
  cancelled: string[];
}

export interface Missed {
  /** Subjects a pause kept a notice from, by keyed reference. Null: events of a flow without subjects. */
  subject: string | null;
  count: number;
  since: number;
}

interface Delivered { body: unknown; headers?: readonly string[] }
/** Sealed as one, so the value cannot be told apart from the address it is for. */
interface CallSecret { origin: string; value: string }
interface PollLeft { cursor: string | number | null; state: RoutineScriptJson | null }
export type HeldBatch = ReadyBatch & { why: FullWhy };
/** What one look came to. `waiting`: subjects that have waited for a bot longer than their flow lets pass in silence, told
 * of once; `crowded`: notices dropped because too many already wait. */
export interface Due {
  ready: ReadyBatch[];
  held: HeldBatch[];
  waiting: { channel: string; count: number }[];
  crowded: { channel: string; count: number }[];
  joined: Joined[];
}

/** What the server says of a change of author, for every way a channel changes. */
export interface Authorship {
  /** Before a revision by someone else: throws when they may not answer for the channel as it would be. `unpause`: it was
   * paused for its former author, which no longer holds; a person turns it on. */
  taking(channel: Channel, after: Pick<NewRevision, "slots">, by: string): { unpause?: boolean };
  /** Once it is written. */
  taken(channel: Channel, previous: string): void;
}

/** A run that ended with its batch. `emitted`: what the event its failure made did; null when it made none, and then its
 * author has to hear of a failure. */
export interface RunEnd { run: string; channel: string; slot: string; emitted: Emitted | null }

/** Who a revision is by when no person made it. */
const SYSTEM = "system";

export interface EventChannels {
  /** The key was missing, damaged or another one when this opened: every channel that was on is paused. */
  readonly keyLost: boolean;
  list(): Channel[];
  get(id: string): Channel | null;
  create(revision: NewRevision): Channel;
  /** Refused with status 409 when `expected` is not the current revision. Security: whoever changes what a channel does
   * answers for it from then on, so what one person wrote never acts in another's name. */
  revise(id: string, expected: number, revision: NewRevision): Channel;
  /** A deleted bot leaves every channel's destinations, in a revision no person made: the author stays. `emptied`:
   * the slots left with nobody. */
  forgetBot(botId: string): { id: string; emptied: string[] }[];
  contentAt(id: string, revision: number): Pick<Channel, "flow" | "slots" | "log" | "unit"> | null;
  revisions(id: string): { number: number; by: string; at: number; card: string | null }[];
  /** A pause keeps nobody's data waiting: what had not started is dropped and counted as missed. `by`: who answers for
   * the channel from now on. */
  setState(id: string, state: "on" | "watching" | "paused", reason?: string, by?: string): { channel: Channel; cancelled: string[] };
  /** Its author says yes, on the web, to its content at this revision. */
  confirm(id: string, revision: number, by: string): void;
  /** A new secret in place of the old one. The first connects the channel. */
  newSecret(id: string, kind: SecretKind): string;
  secret(id: string, kind: SecretKind): string | null;
  /** Decides and stores in one transaction: repeats, subject, batch and trail go in together or not at all. */
  /** `delivery`: what came, of which only the shape is kept, and only when it was ignored. */
  apply(id: string, decide: (known: Known) => Decision, delivery?: Delivered): Applied;
  /** The batches whose wait is over and that may go now, a part at a time: `nextDue` says whether there are more. A silenced or closed subject's are dropped, and those over a
   * limit wait for room; `held` lists the ones that just began to. `groups`: for the slots several bots fill; without it a
   * batch of such a slot goes with no bot. */
  due(groups?: ChannelGroups): Due;
  /** The teams of this channel that grew since the last look at them, each told of once. */
  joined(id: string, groups: ChannelGroups): Joined[];
  /** A bot may be free at this time: looks again then at what waits for one. False when nothing does. */
  freed(at: number): boolean;
  /** When `due` has something to look at again, or null. */
  nextDue(): number | null;
  /** Ties a batch to its queued run. Events still join it until it starts. */
  queued(batch: string, run: string): void;
  /** What the turn of a run is told, read as it starts and the same when it starts again. Later events make the next
   * batch. Null when the run has no batch. */
  /** What a run that began is about, its own events alone; null once it ended. */
  events(run: string): BatchEvent[] | null;
  start(run: string): { batch: ReadyBatch; events: BatchEvent[]; omitted: number; missed: MissedCount | null } | null;
  /** The run ended for good: nothing of its batch is left in the file. */
  /** A failure's event, if the flow takes one, goes in with its end or not at all; the questions of a run that failed or was
   * interrupted are withdrawn. Null when that run held
   * no batch, as once it was settled. */
  finished(run: string, how?: RunFinish): RunEnd | null;
  /** The run was let go while queued, for its first turn or for a second try: its batch waits again instead of ending
   * with it, and a question it left open is withdrawn, since its work is to be done over. False when it has none. */
  waitAgain(run: string): boolean;
  /** At the start: settles the batches a stop left tied to a run. Answers with those that failed, as `finished` does. */
  recover(state: (run: string) => RunState): RunEnd[];
  /** Wakes once each subject a pause kept a notice from that is still open and in conversation with the bot of its
   * destination (`botOf`, by slot; in a group, the one that has the subject), through the same limits as any notice.
   * `left`: how many it wakes nobody for. */
  wakeMissed(id: string, botOf: (slot: string) => string | null, groups?: ChannelGroups): { woken: number; left: number };
  /** What pauses kept from waking anyone and nobody was told of since, oldest first. */
  missed(id: string): Missed[];
  trail(id: string, limit?: number): TrailLine[];
  trailPage(id: string, before: number | null, limit: number): ChannelTrailPage;
  /** What the last 24 hours came to. */
  day(id: string): NonNullable<ChannelView["day"]>;
  /** The conversations of the subjects. They end in the same write as their subject, their channel or its key. */
  readonly conversations: SubjectConversations;
  /** Keeps what an event of a channel not turned on yet looks like, for the first fifty. */
  collect(id: string, delivery: { body: unknown; header: HeaderReader; headers?: readonly string[] }): void;
  /** What `collect` kept, by the event types its flow names; null: any other. Never a value. */
  samples(id: string): { type: string | null; sample: Sample }[];
  /** How many events `samples` is made of, and when the first came; null without any. */
  sampled(id: string): { since: number; events: number } | null;
  forgetSamples(id: string): void;
  /** What the events it ignored while on or watching look like, by reason and type. Never a value. */
  ignored(id: string): ChannelIgnoredGroup[];
  forgetIgnored(id: string): void;
  /** The one way in for an event from inside: what it is checked against, what it does and what counts it are one
   * transaction, as for any other event. */
  emit(signal: Signal): Emitted;
  /** The questions that wait for a person, each with the time it is withdrawn at. */
  readonly questions: SubjectQuestions;
  /** The end of one `take` gave: its event goes in and it leaves in one transaction. Null when it was no longer there. */
  expire(question: Pick<OpenQuestion, "thread" | "id">): Emitted | null;
  /** A secret the channel's calls send, sealed with the origin it is for: a call to any other never gets it. */
  setCallSecret(id: string, name: string, origin: string, value: string): void;
  callSecret(id: string, name: string, origin: string): string | null;
  /** All of them, also those for an address the channel no longer calls. */
  callSecrets(id: string): string[];
  /** Channels that ask their system, on or only watching, whose time has come: the one waiting longest first. */
  duePolls(): string[];
  nextPoll(): number | null;
  /** Where the last reading stopped. With none that can still be compared: now for a cursor that is a time, or null. */
  pollCursor(id: string): string | number | null;
  /** What its script left with the last reading, forgotten when the cursor is. */
  pollState(id: string): RoutineScriptJson | null;
  /** Whose line of work a conversation about this subject is a session of (ADR 0034), as the flow says now; `ref` null: a
   * line of its own. */
  lineKey(channel: string, subject: string | null): Omit<NamedKey, "bot">;
  /** What the flow says now of an event that arrives while the subject's session works. */
  onBusy(channel: string, subject: string | null): OnBusy;
  /** The runs that have a notice of this subject and did not begin. */
  runsToBegin(channel: string, subject: string): string[];
  /** One reading, a part at a time, so whoever runs it can let the server attend to others between parts. Each part is one
   * transaction: its changed items decided and what to compare next time. The cursor moves with the last part, since a
   * list comes in any order: a reading that stops halfway is asked for again, and what was stored of it is not told
   * twice. A list equal to the last one writes only the hour. The first reading, and the first after the call or what is
   * compared changed, only keeps what to compare. */
  polled(id: string, revision: number, polled: Polled): Generator<Applied, void>;
  /** The next round waits longer after each failure in a row, and never less than the system asked for. The channel is
   * paused after MAX_POLL_FAILURES, or MAX_POLL_DENIALS. Nothing read so far is forgotten. `tell`: its owner should know
   * now. `cancelled`: as in `setState`. */
  pollFailed(id: string, revision: number, why: PollFailure, askedMs?: number): { paused: boolean; tell: boolean; cancelled: string[] };
  /** What a bot asked for that a person has not answered. A new revision ends all of a channel's, and so does time. */
  addRequest(request: ChannelRequest): void;
  request(id: string): ChannelRequest | null;
  requests(channel: string): ChannelRequest[];
  /** False when it is no longer there: only one answer counts. */
  takeRequest(id: string): boolean;
  /** Closes the subjects nothing touched for their time and drops what is past its keep. */
  sweep(): { closed: { channel: string; subject: string }[] };
  delete(id: string, what: "channel" | "history"): { cancelled: string[] };
  close(): void;
}

const present = (runs: readonly { run: string | null }[]): string[] => runs.flatMap(({ run }) => (run === null ? [] : [run]));
const optionOf = (flow: FlowDocument, node: string, option: string): unknown => flow.nodes.find(({ id }) => id === node)?.[option];

function rulesOf(flow: FlowDocument, node: string): SubjectRules {
  const hours = (optionOf(flow, node, "idleHours") ?? DEFAULT_IDLE_HOURS) as IdleHours;
  return { node, idleMs: hours === "never" ? null : hours * HOUR, apart: optionOf(flow, node, "conversation") === "per-event" };
}

/** Whether some bot of this destination could answer at all, busy or not. Asked when an event comes for a subject that was
 * given to it: when none can, the subject is nobody's again and goes where the flow says. */
export type SlotAnswers = (channel: Channel, slot: string) => boolean;

export function openEventChannels(dataDir: string, { now = Date.now, authorship, answers = () => true, usedAt }: { now?: () => number; authorship?: Authorship; answers?: SlotAnswers; usedAt?: ConversationUse } = {}): EventChannels {
  const file = openChannelsDb(dataDir), { db, transaction, unhurried } = file;
  let seal: Seal | null = readSeal(dataDir);
  const check = { get: db.prepare("SELECT value FROM meta WHERE key = 'check'"), set: db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('check', ?)") };
  const expected = (check.get.get() as { value: string } | undefined)?.value;
  if (expected === undefined) check.set.run((seal ??= createSeal(dataDir)).ref("check"));
  else if (seal?.ref("check") !== expected) seal = null;

  const sealed = (): Seal => seal ?? refuse(409, "The key of the event channels is gone. Give each channel a new secret, or put the key's file back and restart.");
  const channels = channelRows(db), subjects = subjectRows(db, sealed, usedAt), batches = batchRows(db, sealed), receipts = receiptRows(db), trail = trailRows(db), polls = pollRows(db), asked = requestRows(db), questions = questionRows(db), conversations = conversationRows(db, now), members = memberRows(db), ignored = ignoredRows(db);
  if (!seal) db.prepare("UPDATE channels SET state = 'paused', paused_reason = ? WHERE state IN ('on', 'watching')").run(KEY_LOST);
  let unqueued = seal ? batches.unqueued() : [];

  const rows = {
    samples: db.prepare("SELECT type, sample, at FROM samples WHERE channel = ? AND at > ? ORDER BY type"),
    putSample: db.prepare("INSERT INTO samples (channel, type, sample, at) VALUES (?, ?, ?, ?) ON CONFLICT (channel, type) DO UPDATE SET sample = excluded.sample"),
    dropSamples: db.prepare("DELETE FROM samples WHERE channel = ?"),
    oldSamples: db.prepare("DELETE FROM samples WHERE at <= ?"),
  };
  const samplesOf = (id: string) => (rows.samples.all(id, now() - SAMPLE_KEEP_MS) as { type: string; sample: string }[]).map(({ type, sample }) => ({ type: type || null, sample: JSON.parse(sample) as Sample }));

  /** Everything the old key protected can never be read again, so it goes, and each channel's log says how much. */
  function renewKey(): Seal {
    const next = createSeal(dataDir);
    for (const { channel, events } of batches.counts()) trail.add(channels.need(channel), { at: now(), effect: "lost", why: KEY_LOST, count: events });
    db.exec("DELETE FROM batches; DELETE FROM subjects; DELETE FROM missed; DELETE FROM receipts; DELETE FROM call_secrets; DELETE FROM members; DELETE FROM emissions; UPDATE questions SET state = 'withdrawn'");
    polls.forget();
    conversations.endAll();
    channels.forgetSecrets();
    check.set.run(next.ref("check"));
    return next;
  }

  function openCall(id: string, name: string, kept: Uint8Array): CallSecret | null {
    const opened = seal?.open("call", JSON.stringify([id, name]), kept) ?? null;
    return opened === null ? null : JSON.parse(opened) as CallSecret;
  }
  const assign = (groups: ChannelGroups) => assigning({ batches, subjects, members, conversations: conversations.door }, groups, now());
  const sourceOf = (flow: FlowDocument) => flow.nodes.find((node) => node.type === "source")!;
  /** Any edit may be the repair, so what failed before it no longer counts. */
  const setPoll = ({ id, flow }: Channel) => { const poll = sourceOf(flow).poll as { everyMinutes: number } | undefined; if (poll) polls.set(id, poll.everyMinutes * 60_000); else polls.drop(id); };
  /** The channel a round was for, unless it changed, stopped or went away meanwhile. */
  const asking = (id: string, revision: number): Channel | null => {
    const channel = channels.get(id);
    return channel && channel.revision === revision && (channel.state === "on" || channel.state === "watching") ? channel : null;
  };

  /** Nothing when it can no longer be compared with a new reading. */
  function pollLeft({ id, flow }: Channel): PollLeft {
    const last = polls.last(id), kept = seal && last?.cursor && last.basis === seal.ref("basis", id, pollBasis(flow)) ? seal.open("cursor", id, last.cursor) : null;
    return kept === null ? { cursor: null, state: null } : JSON.parse(kept) as PollLeft;
  }

  /** What had not started is dropped and counted as missed. */
  function quiet(id: string): string[] {
    const dropped = batches.drop(id);
    for (const one of dropped) if (one.events) subjects.miss(id, one.subject, one.events, one.since, one);
    return present(dropped);
  }

  const reaches = ({ flow }: Channel, { node, slot }: { node: string; slot: string }): boolean => (optionOf(flow, node, "to") as { slot: string }[] | undefined)?.some((to) => to.slot === slot) === true;
  const filled = ({ slots }: Pick<Channel, "slots">, slot: string): boolean => { const filling = slots[slot]; return filling !== undefined && (!("bots" in filling) || filling.bots.length > 0); };
  const able = (channel: Channel, slot: string): boolean => filled(channel, slot) && answers(channel, slot);
  const limitsOf = ({ flow }: Channel, node: string) => ({ perMinute: (optionOf(flow, node, "perMinute") ?? DEFAULT_PER_MINUTE) as number, perDay: flow.perDay ?? DEFAULT_PER_DAY, perSubject: subjectLimit(flow, node).perDay });

  /** Whom an event from inside gave this subject to, unless nobody there can answer now, which gives it back to the rules. */
  function ownerOf(channel: Channel, ref: string): SubjectOwner | null {
    const owner = subjects.owner(channel.id, ref);
    if (!owner || (reaches(channel, owner) && able(channel, owner.slot))) return owner;
    subjects.own(channel.id, ref, null);
    return null;
  }
  /** Whether a question of the subject's conversation was asked by another destination. With a conversation for each event, none is left behind. */
  const asksElsewhere = (channel: Channel, ref: string, slot: string): boolean => {
    const talks = conversations.door.apart(channel.id, ref) ? null : conversations.door.current(channel.id, ref);
    return talks !== null && questions.door.of(talks.thread).some((one) => one.slot !== slot);
  };

  /** The step of the flow this subject entered at, or its first one. */
  const subjectStep = (id: string, ref: string | null) => {
    if (ref === null) return undefined;
    const steps = channels.need(id).flow.nodes.filter(({ type }) => type === "subject"), entered = subjects.entered(id, ref);
    return steps.find((one) => one.id === entered) ?? steps[0];
  };
  /** What the notice of an event from inside waits for, once in its batch; null when it goes at its time. The event is counted
   * here, in the place it takes. */
  function roomFor(channel: Channel, ref: string, { node, slot }: { node: string; slot: string }, added: Added, at: number): NonNullable<Done["held"]> | null {
    const limit = insideLimit(channel.flow, subjects.entered(channel.id, ref)), place = added.anew && added.origin !== "outside" ? receipts.insideFull(channel.id, ref, limit, at) : null;
    const inside = place === null ? null : receipts.insideWait(channel.id, ref, limit, at) ?? place;
    receipts.emitted(channel.id, ref, place ?? at);
    if (!added.waits) return null;
    const due = Math.max(at, added.due), full = inside === null ? receipts.full(channel.id, slot, ref, limitsOf(channel, node), due, batches.ahead(channel.id, slot, added.id, due)) : { until: inside, why: "inside" as const };
    return full && { until: Math.max(full.until, due), why: full.why };
  }

  /** One outcome in the file. `repeat` tells apart the items of one body that share an id; null: whoever hands it over
   * already knows it is new. */
  function put(channel: Channel, { event, subject, effect: ruled }: Outcome, repeat: number | null, cancelled: string[], inside?: Inside): Done {
    const at = now(), ref = inside?.ref ?? (subject && sealed().ref("subject", channel.id, subject.key));
    let effect = ruled;
    const answer = (kind: TrailLine["effect"], why: string | null, more: Partial<TrailLine> = {}): Done => {
      trail.add(channel, { at, effect: kind, why, node: "node" in effect ? effect.node ?? null : null, subject: ref, signal: inside?.signal ?? null, ...more });
      return { effect: kind, why, ...(more.slot ? { slot: more.slot } : {}), ...(effect.is === "state" ? { set: effect.set } : {}) };
    };
    const whyOf = () => (effect.is === "unexpected" ? effect.what : effect.is === "ignored" ? effect.why : null);
    if (!event) return answer(effect.is, whyOf());
    const again = repeat !== null && receipts.repeated(channel.id, sealed().ref("event", channel.id, event.type ?? "", event.id, String(repeat)), at);
    const ends = effect.is === "state" && (effect.set === "silenced" || effect.set === "closed");
    if (again && !ends) return answer("ignored", "repeated");
    if (effect.is === "wake" && ref && !inside) {
      // One that opens anew is nobody's yet, though what it was before may still be there.
      const { slot } = effect, owner = subject!.fresh ? null : ownerOf(channel, ref);
      if (owner && keeps(owner, slot)) { if (owner.slot !== slot) effect = { ...effect, node: owner.node, slot: owner.slot }; }
      else if (owner && channel.state !== "watching") subjects.own(channel.id, ref, null);
    }
    const nobody = inside !== undefined && effect.is === "wake" && channel.state === "on" && !able(channel, effect.slot);
    if (inside && (effect.is !== "wake" || nobody || channel.state !== "on")) receipts.emitted(channel.id, inside.ref, at);
    if (nobody && effect.is === "wake") return answer("ignored", "nobody", { slot: effect.slot });
    if (subject && ref) subjects.write(channel.id, ref, again && subject.before ? { ...subject.before, status: subject.after.status, ...(subject.after.status === "closed" ? { last: undefined } : {}) } : subject.after, rulesOf(channel.flow, subject.node), at);
    if (subject && ref && !again && subject.fresh) over(channel.id, ref);
    if (ref && ends) {
      const dropped = batches.drop(channel.id, ref);
      cancelled.push(...present(dropped));
      if (effect.is === "state" && effect.set === "closed") { subjects.unmiss(channel.id, ref); over(channel.id, ref, event.type ?? channel.flow.name); }
      else {
        if (subject!.before?.status !== "silenced") subjects.silence(channel.id, ref, 0, at);
        for (const { events, since } of dropped) subjects.silence(channel.id, ref, events, since);
      }
    }
    if (ref && effect.is === "ignored" && effect.why === "silenced") subjects.silence(channel.id, ref, 1, at);
    if (effect.is !== "wake") return answer(effect.is, again ? "repeated" : whyOf());
    const { node, slot } = effect;
    if (ref && !inside && ruled.is === "wake") subjects.ruled(channel.id, ref, ruled.slot);
    if (channel.state === "paused") {
      subjects.miss(channel.id, ref, 1, at, effect);
      return answer("ignored", "paused", { slot });
    }
    if (channel.state === "watching") return answer("would-wake", null, { slot });
    const passed = inside !== undefined && slot !== inside.from, told = inside
      ? insideNotice(channel.flow, effect.fields, { ...event, server: inside.server }, inside.last)
      : noticeFields(effect.fields, graphOf(channel.flow, channelLists).fields, event.fields);
    if (inside && (passed || (subjects.owner(channel.id, inside.ref)?.slot ?? slot) !== slot)) subjects.own(channel.id, inside.ref, { node, slot });
    if (ref && ((passed && (!inside!.server || !conversations.door.apart(channel.id, ref))) || asksElsewhere(channel, ref, slot))) questions.withdraw(channel.id, ref);
    if (ref && !inside && receipts.insideWait(channel.id, ref, insideLimit(channel.flow, subject!.node), at) !== null) batches.loosen(channel.id, ref, at);
    const added = batches.add({ channel: channel.id, subject: ref, node, slot }, effect.waitMs, { type: event.type, at: event.at, fields: told, ...(inside ? {} : { outside: true as const }) }, at, { origin: !inside ? "outside" : inside.server ? "server" : "bot", passed });
    if (added.cancelled !== null) cancelled.push(added.cancelled);
    const done = answer("wake", null, { slot, bytes: added.bytes }), held = inside && roomFor(channel, inside.ref, effect, added, at);
    if (!held) return done;
    batches.hold(added.id, held.until);
    return { ...done, ...answer("held", held.why, { slot }), effect: "wake", held };
  }
  /** A subject that ended takes along its conversation, its owner and what its bots still asked. */
  function over(channel: string, ref: string, event?: string): void { conversations.endSubject(channel, ref, event); subjects.place(channel, ref, null); questions.withdraw(channel, ref); }

  /** The outcomes of one delivery in the file, and what the ignored ones looked like: once for each reason, however many of
   * its items came to it. */
  function putAll(channel: Channel, outcomes: readonly Outcome[], repeats: readonly number[] | null, cancelled: string[], delivery?: Delivered): Applied["results"] {
    const noted = new Set<string>();
    return outcomes.map((outcome, index) => {
      const { effect, why } = put(channel, outcome, repeats?.[index] ?? null, cancelled), type = outcome.event?.type ?? outcome.foreign ?? null;
      const kept = effect === "unexpected" ? "unexpected" : effect === "ignored" && IGNORED_KEPT.has(why) ? why as ChannelIgnoredWhy : null, same = JSON.stringify([kept, type]);
      if (kept && delivery && channel.log && channel.state !== "paused" && !noted.has(same)) ignored.note(channel.id, { why: kept, type, ...delivery }, now());
      noted.add(same);
      return { effect, why };
    });
  }
  const door = signalDoor({ channel: channels.get, subjects, batches, receipts, trail, questions, conversations: conversations.door, seal: sealed, now, put: (channel, outcome, inside, cancelled) => put(channel, outcome, null, cancelled, inside) });

  /** Tells, once for each subject, that a slot has nobody free for too long: with it, of all that wait there. */
  function late(channel: Channel, node: string, slot: string, since: number | null, at: number, found: Due): void {
    if (since === null || at - since < ((optionOf(channel.flow, node, "tellAfterMinutes") ?? DEFAULT_TELL_AFTER_MINUTES) as number) * 60_000) return;
    const count = batches.tell(channel.id, slot), same = found.waiting.find((one) => one.channel === channel.id);
    if (same) same.count += count; else if (count) found.waiting.push({ channel: channel.id, count });
  }

  return {
    get keyLost() { return seal === null; },
    list: channels.list,
    get: channels.get,
    create: (revision) => transaction(() => {
      const channel = channels.need(channels.create(revision, now()));
      setPoll(channel);
      return channel;
    }),
    revise(id, expectedRevision, revision) {
      const before = channels.need(id), { flow, slots, log, unit, by } = revision;
      const takes = by !== SYSTEM && by !== before.author && !isDeepStrictEqual([before.flow, before.slots, before.log, before.unit], [flow, slots, log, unit]);
      const after = transaction(() => {
        // Security invariant: only who answers for it from here on clears the mark on its content.
        const clears = revision.unconfirmed !== false || takes || by === before.author;
        channels.revise(id, expectedRevision, clears ? revision : { ...revision, unconfirmed: undefined }, now());
        const { unpause = false } = (takes && authorship?.taking(before, revision, by)) || {};
        if (takes) channels.setAuthor(id, by);
        if (unpause && before.state === "paused") channels.setState(id, "paused", null);
        for (const slot of Object.keys(before.slots)) if (!isDeepStrictEqual(before.slots[slot], slots[slot])) members.forget(id, slot);
        asked.end(id);
        batches.recheck(id, now());
        subjects.disown(id, (owner) => filled(revision, owner.slot) && reaches({ ...before, flow }, owner));
        const channel = channels.need(id);
        setPoll(channel);
        return channel;
      });
      if (takes) authorship?.taken(after, before.author);
      return after;
    },
    forgetBot(botId) {
      return channels.list().flatMap(({ id, flow, slots, log, unit, revision }) => {
        const emptied: string[] = [];
        let named = false;
        const next = Object.fromEntries(Object.entries(slots).flatMap(([slot, filling]) => {
          if (!("bots" in filling) || !filling.bots.includes(botId)) return [[slot, filling]];
          named = true;
          const bots = filling.bots.filter((one) => one !== botId);
          if (bots.length) return [[slot, { bots }]];
          emptied.push(slot);
          return [];
        }));
        if (!named) return [];
        this.revise(id, revision, { flow, slots: next, log, unit, by: SYSTEM });
        return [{ id, emptied }];
      });
    },
    runsToBegin: batches.runsToBegin,
    onBusy: (id, ref) => (subjectStep(id, ref)?.onBusy ?? "answer") as OnBusy,
    lineKey(id, ref) {
      const step = subjectStep(id, ref);
      return { origin: (step?.about ?? "item") as LineOrigin, source: id, ref: step?.memory === "disposable" ? null : ref, ...(step?.label === undefined ? {} : { label: step.label as string }) };
    },
    contentAt: channels.contentAt,
    revisions: channels.revisions,
    setState(id, state, reason, by) {
      const previous = channels.need(id).author;
      const cancelled = transaction(() => {
        const asks = findEntry(channelLists, "sources", sourceOf(channels.need(id).flow).mode)?.asks === true;
        if (state !== "paused") {
          if (!seal || (!asks && !channels.sealed(id, "secret"))) refuse(409, "Give this channel a secret before turning it on.");
          if (asks) { channels.connect(id); polls.retry(id); }
        }
        channels.setState(id, state, state === "paused" ? reason ?? null : null);
        if (by !== undefined) channels.setAuthor(id, by);
        if (state !== "paused") rows.dropSamples.run(id);
        if (state === "on" || !seal) return [];
        return quiet(id);
      });
      if (state !== "on") file.erased();
      const channel = channels.need(id);
      if (channel.author !== previous) authorship?.taken(channel, previous);
      return { channel, cancelled };
    },
    confirm(id, revision, by) {
      const channel = channels.need(id);
      if (channel.author !== by) throw Object.assign(userErrorThrown("serverError.automation.confirmAuthor"), { status: 403 });
      if (channel.revision !== revision) throw Object.assign(userErrorThrown("serverError.automation.confirmChanged"), { status: 409 });
      transaction(() => { channels.confirmed(id); });
    },
    newSecret(id, kind) {
      const secret = randomBytes(32).toString("base64url");
      transaction(() => {
        channels.need(id);
        const key = seal ?? renewKey();
        channels.setSealed(id, kind, key.seal(kind, id, secret));
        seal = key;
      });
      return secret;
    },
    secret(id, kind) {
      const kept = channels.sealed(id, kind);
      return kept && seal ? seal.open(kind, id, kept) : null;
    },
    apply(id, decided, delivery) {
      const cancelled: string[] = [];
      const results = transaction(() => {
        const channel = channels.need(id), key = sealed();
        if (channel.state === "draft") refuse(409, "This channel is not on.");
        const { outcomes, omitted } = decided({ now: now(), subject: (subject) => subjects.read(id, key.ref("subject", id, subject), now()) });
        const seen = new Map<string, number>();
        const repeats = outcomes.map(({ event }) => {
          const same = JSON.stringify([event?.type, event?.id]), repeat = seen.get(same) ?? 0;
          seen.set(same, repeat + 1);
          return repeat;
        });
        const all = putAll(channel, outcomes, repeats, cancelled, delivery && { body: delivery.body, headers: delivery.headers });
        if (omitted) trail.add(channel, { at: now(), effect: "ignored", why: "too-many-items", count: omitted });
        return all;
      });
      if (results.some(({ effect }) => effect === "state")) file.erased();
      return { results, cancelled };
    },
    due(groups) {
      const found: Due = { ready: unqueued, held: [], waiting: [], crowded: [], joined: [] };
      unqueued = [];
      if (!seal) return found;
      transaction(() => {
        const at = now(), group = groups && assign(groups), dropped = new Map<string, number>();
        for (const { id, channel: owner, subject, node, slot, round, status, origin, passed, unassigned_at: since, told } of batches.due(at)) {
          const channel = channels.need(owner), batch: ReadyBatch = { id, channel: owner, subject, node, slot, round };
          const state = subject === null ? null : subjects.read(owner, subject, at)?.status;
          if (state === "silenced" || state === "closed") { batches.remove(id); trail.add(channel, { at, effect: "ignored", why: state, node, slot, subject }); continue; }
          const until = subject === null || origin === "outside" ? null : receipts.insideWait(owner, subject, insideLimit(channel.flow, subjects.entered(owner, subject)), at);
          const full = until === null ? receipts.full(owner, slot, subject, limitsOf(channel, node), at) : { until, why: "inside" as const };
          if (full) {
            batches.hold(id, full.until);
            if (status !== "held") { found.held.push({ ...batch, why: full.why }); trail.add(channel, { at, effect: "held", why: full.why, node, slot, subject }); }
            continue;
          }
          const team = group?.team(channel, slot);
          if (team || groups?.paused?.(channel, slot)) {
            const jumps = Boolean(team) && status !== "unassigned" && group!.jumps(channel, slot, subject);
            const bot = !team || jumps ? null : group!.choose(channel, slot, subject, (optionOf(channel.flow, node, "distribute") ?? DEFAULT_DISTRIBUTE) as string);
            if (bot === null && !passed && status !== "unassigned" && batches.unassigned(owner, slot) >= ((optionOf(channel.flow, node, "maxWaiting") ?? DEFAULT_MAX_WAITING) as number)) {
              batches.remove(id);
              trail.add(channel, { at, effect: "ignored", why: "group-full", node, slot, subject });
              dropped.set(owner, (dropped.get(owner) ?? 0) + 1);
              continue;
            }
            if (bot === null) { batches.unassign(id, at, at + LOOK_FOR_BOT_MS); if (jumps) batches.look(owner, slot, at); if (!told) late(channel, node, slot, since, at, found); continue; }
            batch.bot = bot;
          }
          batches.release(id, at, batch.bot ?? null);
          receipts.release(owner, slot, subject, at);
          if (subject !== null) receipts.insideGone(owner, subject, at);
          trail.add(channel, { at, effect: "sent", node, slot, subject });
          found.ready.push(batch);
        }
        found.crowded = [...dropped].map(([channel, count]) => ({ channel, count }));
        found.joined = group?.joined ?? [];
      });
      return found;
    },
    joined: (id, groups) => transaction(() => {
      const channel = channels.need(id), group = assign(groups);
      for (const slot of Object.keys(channel.slots)) group.team(channel, slot);
      return group.joined;
    }),
    freed: (at) => batches.freed(at),
    nextDue: () => (unqueued.length ? now() : batches.next()),
    waitAgain: (run) => transaction(() => {
      const waits = batches.waitAgain(run, now());
      if (waits) questions.withdrawRun(run, "interrupted");
      return waits;
    }),
    queued(batch, run) { if (!batches.queued(batch, run)) refuse(409, "This batch is not waiting for a run."); },
    start: (run) => transaction(() => batches.start(run, ({ channel, subject, slot }) => {
      if (subject === null) return null;
      conversations.turn(channel, subject, slot);
      return subjects.unmiss(channel, subject);
    })),
    events: (run) => batches.eventsOf(run),
    finished(run, how = "ended") { const end = transaction(() => door.ended(run, how)); if (end) file.erased(); return end; },
    recover(state) {
      const failed = transaction(() => batches.recover(state).flatMap(({ run, how }) => { const end = door.ended(run, how); return end && how === "failed" ? [end] : []; }));
      unqueued = seal ? batches.unqueued() : [];
      file.erased();
      return failed;
    },
    wakeMissed: (id, botOf, groups) => transaction(() => {
      const channel = channels.need(id), at = now(), group = groups && assign(groups);
      let woken = 0, left = 0;
      for (const { subject, node, slot } of channel.state === "on" ? subjects.missed(id) : []) {
        const goes = reaches(channel, { node, slot });
        const talks = subject === null ? null : conversations.door.current(id, subject);
        const bot = group?.team(channel, slot) ? group.holder(channel, slot, subject) : botOf(slot);
        // One given to this destination right before the pause has not talked to it yet.
        const given = subject !== null && subjects.owner(id, subject)?.slot === slot;
        const same = talks !== null && talks.bot === bot, state = subject === null ? null : subjects.read(id, subject, at);
        if (!goes || (!given && !same) || state?.status !== "open") { left++; continue; }
        const told = same ? [] : insideNotice(channel.flow, optionOf(channel.flow, node, "fields") as string[], { fields: {}, server: true }, state.last);
        if (batches.open({ channel: id, subject: subject!, node, slot }, at, told.length ? { type: null, at: null, fields: told } : undefined)) woken++;
      }
      return { woken, left };
    }),
    missed: (id) => subjects.missed(id).map(({ subject, count, since }) => ({ subject, count, since })),
    conversations: conversations.door,
    setCallSecret(id, name, origin, value) {
      const at = URL.canParse(origin) ? new URL(origin) : null;
      if (at?.protocol !== "https:" && at?.protocol !== "http:") refuse(400, "Say which http or https address this secret is for.");
      if (value.length > MAX_CALL_SECRET || !/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/.test(value)) refuse(400, "A header cannot carry this secret.");
      transaction(() => {
        channels.need(id);
        const key = seal ?? renewKey();
        polls.setSecret(id, name, key.seal("call", JSON.stringify([id, name]), JSON.stringify({ origin: at.origin, value } satisfies CallSecret)));
        polls.retry(id);
        seal = key;
      });
      file.erased();
    },
    callSecret(id, name, origin) {
      const kept = polls.secret(id, name), opened = kept && openCall(id, name, kept);
      return opened?.origin === origin ? opened.value : null;
    },
    callSecrets: (id) => polls.secrets(id).flatMap(({ name, sealed: kept }) => openCall(id, name, kept)?.value ?? []),
    duePolls: () => polls.due(now()),
    nextPoll: polls.next,
    pollCursor(id) {
      const channel = channels.get(id);
      if (!channel) return null;
      const last = pollLeft(channel).cursor;
      if (last !== null) return last;
      const { cursor, cursorAs = "value" } = sourceOf(channel.flow).poll as { cursor?: string; cursorAs?: CursorAs };
      return cursor === undefined ? null : startCursor(cursorAs, now());
    },
    pollState(id) { const channel = channels.get(id); return channel ? pollLeft(channel).state : null; },
    *polled(id, revision, { items, cursor, state: given }) {
      const channel = asking(id, revision);
      if (!channel) return;
      const key = sealed(), at = now(), basis = key.ref("basis", id, pollBasis(channel.flow));
      const summary = key.ref("summary", id, ...items.map(({ key: name, compared }) => JSON.stringify([name, compared])).sort());
      const nothing: Applied = { results: [], cancelled: [] };
      const before = pollLeft(channel), state = given === undefined ? before.state : given, moved = JSON.stringify(state) !== JSON.stringify(before.state);
      const left = () => (cursor === null && state === null ? null : key.seal("cursor", id, JSON.stringify({ cursor, state } satisfies PollLeft)));
      if (unhurried(() => polls.same(id, basis, summary, at) && (!moved || (polls.left(id, left()), true)))) { yield nothing; file.settle(); return; }
      const first = polls.last(id)?.basis !== basis;
      unhurried(() => polls.begin(id, first));
      yield nothing;
      while (first && unhurried(() => polls.clear(id))) yield nothing;
      let next = 0, states = false;
      do {
        const part = unhurried((): Applied | null => {
          const current = asking(id, revision), until = performance.now() + POLL_PART_MS, cancelled: string[] = [], results: Applied["results"] = [];
          if (!current) return null;
          for (const end = Math.min(next + POLL_PART_ITEMS, items.length); next < end && performance.now() < until; next++) {
            const { key: name, compared, item } = items[next]!;
            const same = polls.keep(id, key.ref("item", id, name), key.ref("compared", id, name, compared), at);
            if (first || same) continue;
            const { outcomes, omitted } = decide(current.flow, { body: item, header: () => undefined }, { now: at, subject: (subject) => subjects.read(id, key.ref("subject", id, subject), at) });
            if (omitted) trail.add(current, { at, effect: "ignored", why: "too-many-items", count: omitted });
            results.push(...putAll(current, outcomes, null, cancelled, { body: item }));
          }
          if (next === items.length) polls.read(id, { basis, summary, cursor: left(), at });
          return { results, cancelled };
        });
        if (!part) break;
        states ||= part.results.some(({ effect }) => effect === "state");
        yield part;
        if (file.settle()) yield nothing;
      } while (next < items.length);
      if (states) file.erased();
    },
    pollFailed(id, revision, why, askedMs = 0) {
      const outcome = transaction(() => {
        const channel = asking(id, revision);
        if (!channel) return { paused: false, tell: false, cancelled: [] };
        const at = now(), last = polls.last(id), failures = (last?.failures ?? 0) + 1, denied = why === "denied" ? (last?.denied ?? 0) + 1 : 0;
        polls.failed(id, { failures, denied, waitMs: Math.max(askedMs, Math.min(POLL_FIRST_RETRY_MS * 2 ** (failures - 1), POLL_LAST_RETRY_MS)), at });
        trail.add(channel, { at, effect: "poll-failed", why });
        if (failures < MAX_POLL_FAILURES && denied < MAX_POLL_DENIALS) return { paused: false, tell: failures === POLL_TELL_AT, cancelled: [] };
        channels.setState(id, "paused", POLL_FAILING);
        trail.add(channel, { at, effect: "paused", why: POLL_FAILING });
        return { paused: true, tell: true, cancelled: quiet(id) };
      });
      if (outcome.paused) file.erased();
      return outcome;
    },
    collect: (id, { body, header, headers }) => transaction(() => {
      const channel = channels.need(id), at = now();
      if (channel.state !== "draft") refuse(409, "This channel takes its events now.");
      rows.oldSamples.run(at - SAMPLE_KEEP_MS);
      const kept = samplesOf(id);
      if (kept.reduce((sum, { sample }) => sum + sample.events, 0) >= MAX_SAMPLE_EVENTS) return;
      const type = takenType(sourceOf(channel.flow), { body, header }), fresh = sampleOf(body, headers), last = kept.find((one) => one.type === type)?.sample;
      rows.putSample.run(id, type ?? "", JSON.stringify(last ? joinSamples(last, fresh) : fresh), at);
    }),
    samples: samplesOf,
    sampled(id) {
      const kept = rows.samples.all(id, now() - SAMPLE_KEEP_MS) as { sample: string; at: number }[];
      return kept.length ? { since: Math.min(...kept.map(({ at }) => at)), events: kept.reduce((sum, { sample }) => sum + (JSON.parse(sample) as Sample).events, 0) } : null;
    },
    forgetSamples: (id) => { rows.dropSamples.run(id); },
    ignored: (id) => ignored.of(id, now()),
    forgetIgnored: (id) => { ignored.forget(id); },
    emit(signal) {
      const emitted = transaction(() => door.emit(signal));
      if (emitted.effect.is === "state") file.erased();
      return emitted;
    },
    questions: questions.door,
    expire(question) {
      const emitted = transaction(() => door.expire(question));
      if (emitted?.effect.is === "state") file.erased();
      return emitted;
    },
    trail: (id, limit = 100) => trail.last(id, limit),
    trailPage: trail.page,
    day: (id) => trail.since(id, now() - 24 * HOUR),
    addRequest: (request) => transaction(() => { asked.add(request); }),
    request: (id) => asked.get(id, now()),
    requests: (id) => asked.of(id, now()),
    takeRequest: (id) => asked.take(id, now()),
    sweep() {
      const swept = transaction(() => {
        const at = now(), closed = subjects.closeIdle(at);
        for (const { channel, subject } of closed) { conversations.endSubject(channel, subject); questions.withdraw(channel, subject); }
        rows.oldSamples.run(at - SAMPLE_KEEP_MS);
        subjects.prune(at - KEEP_MS);
        trail.prune(at - KEEP_MS);
        receipts.prune(at);
        polls.prune(KEEP_MS);
        asked.prune(at);
        ignored.prune(at);
        return { closed };
      });
      if (swept.closed.length) file.erased();
      return swept;
    },
    delete(id, what) {
      const cancelled = transaction(() => {
        channels.need(id);
        const runs = present(batches.drop(id));
        conversations.endChannel(id);
        if (what === "channel") channels.remove(id);
        // The notices already sent still count for the limits.
        else for (const table of ["batches", "subjects", "missed", "receipts", "trail", "samples", "members", "questions", "ignored"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(id);
        if (what === "history") polls.forget(id);
        return runs;
      });
      file.erased();
      return { cancelled };
    },
    close: () => { if (db.isOpen) db.close(); },
  };
}
