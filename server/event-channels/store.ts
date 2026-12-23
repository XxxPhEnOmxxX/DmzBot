// Where the event channels live, and the only way in. An event's decision, the state of its subject, its batch and its
// line in the log are one transaction, so a crash leaves all of them or none.
import { randomBytes } from "node:crypto";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { batchRows, type BatchEvent, type ReadyBatch } from "./batches.ts";
import { type Channel, channelRows, type ChannelState, type NewRevision, refuse, type SecretKind } from "./channels.ts";
import { openChannelsDb } from "./db.ts";
import { DEFAULT_PER_DAY } from "./diff.ts";
import type { Decision, Known, Outcome } from "./engine.ts";
import { noticeFields } from "./notice-fields.ts";
import { receiptRows } from "./receipts.ts";
import type { HeaderReader } from "./registry/contract.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { DEFAULT_IDLE_HOURS } from "./registry/nodes/subject.ts";
import { DEFAULT_PER_MINUTE } from "./registry/nodes/wake.ts";
import { joinSamples, MAX_SAMPLE_EVENTS, type Sample, sampleOf } from "./sample.ts";
import { createSeal, readSeal, type Seal } from "./seal.ts";
import { takenType } from "./source-fields.ts";
import { subjectRows } from "./subjects.ts";
import { type TrailLine, trailRows } from "./trail.ts";

export { CHANNELS_DB_FILE } from "./db.ts";
export type { BatchEvent, Channel, ChannelState, NewRevision, ReadyBatch, TrailLine };

const HOUR = 3_600_000;
const KEEP_MS = 90 * 24 * HOUR;
/** What a channel nobody turned on was sent is not kept without an owner. Counted from the first event of each type. */
export const SAMPLE_KEEP_MS = 24 * HOUR;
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

export interface EventChannels {
  /** The key was missing, damaged or another one when this opened: every channel that was on is paused. */
  readonly keyLost: boolean;
  list(): Channel[];
  get(id: string): Channel | null;
  create(revision: NewRevision): Channel;
  /** Refused with status 409 when `expected` is not the current revision. */
  revise(id: string, expected: number, revision: NewRevision): Channel;
  revisions(id: string): { number: number; by: string; at: number; card: string | null }[];
  /** A pause keeps nobody's data waiting: what had not started is dropped and counted as missed. */
  setState(id: string, state: "on" | "watching" | "paused", reason?: string): { channel: Channel; cancelled: string[] };
  /** A new secret in place of the old one. The first connects the channel. */
  newSecret(id: string, kind: SecretKind): string;
  secret(id: string, kind: SecretKind): string | null;
  /** Decides and stores in one transaction: repeats, subject, batch and trail go in together or not at all. */
  apply(id: string, decide: (known: Known) => Decision): Applied;
  /** The batches whose wait is over and that may go now, a part at a time: `nextDue` says whether there are more. A silenced or closed subject's are dropped, and those over a
   * limit wait for room; `held` lists the ones that just began to. */
  due(): { ready: ReadyBatch[]; held: ReadyBatch[] };
  /** When `due` has something to look at again, or null. */
  nextDue(): number | null;
  /** Ties a batch to its queued run. Events still join it until it starts. */
  queued(batch: string, run: string): void;
  /** What the turn is told, read as it starts. Later events make the next batch. */
  start(batch: string): { events: BatchEvent[]; omitted: number; missed: { count: number; since: number } | null } | null;
  /** The message is in the conversation: nothing of the batch is left in the file. */
  done(batch: string): void;
  /** What pauses kept from waking anyone and nobody was told of since, oldest first. */
  missed(id: string): Missed[];
  trail(id: string, limit?: number): TrailLine[];
  /** Keeps what an event of a channel not turned on yet looks like, for the first fifty. */
  collect(id: string, delivery: { body: unknown; header: HeaderReader; headers?: readonly string[] }): void;
  /** What `collect` kept, by the event types its flow names; null: any other. Never a value. */
  samples(id: string): { type: string | null; sample: Sample }[];
  forgetSamples(id: string): void;
  /** Closes the subjects nothing touched for their time and drops what is past its keep. */
  sweep(): { closed: { channel: string; subject: string }[] };
  delete(id: string, what: "channel" | "history"): { cancelled: string[] };
  close(): void;
}

const present = (runs: readonly { run: string | null }[]): string[] => runs.flatMap(({ run }) => (run === null ? [] : [run]));
const optionOf = (flow: FlowDocument, node: string, option: string): unknown => flow.nodes.find(({ id }) => id === node)?.[option];

function idleMs(flow: FlowDocument, node: string): number | null {
  const hours = (optionOf(flow, node, "idleHours") ?? DEFAULT_IDLE_HOURS) as number | "never";
  return hours === "never" ? null : hours * HOUR;
}

export function openEventChannels(dataDir: string, { now = Date.now }: { now?: () => number } = {}): EventChannels {
  const file = openChannelsDb(dataDir), { db, transaction } = file;
  let seal: Seal | null = readSeal(dataDir);
  const check = { get: db.prepare("SELECT value FROM meta WHERE key = 'check'"), set: db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('check', ?)") };
  const expected = (check.get.get() as { value: string } | undefined)?.value;
  if (expected === undefined) check.set.run((seal ??= createSeal(dataDir)).ref("check"));
  else if (seal?.ref("check") !== expected) seal = null;

  const sealed = (): Seal => seal ?? refuse(409, "The key of the event channels is gone. Give each channel a new secret, or put the key's file back and restart.");
  const channels = channelRows(db), subjects = subjectRows(db, sealed), batches = batchRows(db, sealed), receipts = receiptRows(db), trail = trailRows(db);
  if (!seal) db.prepare("UPDATE channels SET state = 'paused', paused_reason = ? WHERE state IN ('on', 'watching')").run(KEY_LOST);
  let unqueued = seal ? batches.unqueued() : [];

  const rows = {
    samples: db.prepare("SELECT type, sample FROM samples WHERE channel = ? AND at > ? ORDER BY type"),
    putSample: db.prepare("INSERT INTO samples (channel, type, sample, at) VALUES (?, ?, ?, ?) ON CONFLICT (channel, type) DO UPDATE SET sample = excluded.sample"),
    dropSamples: db.prepare("DELETE FROM samples WHERE channel = ?"),
    oldSamples: db.prepare("DELETE FROM samples WHERE at <= ?"),
  };
  const samplesOf = (id: string) => (rows.samples.all(id, now() - SAMPLE_KEEP_MS) as { type: string; sample: string }[]).map(({ type, sample }) => ({ type: type || null, sample: JSON.parse(sample) as Sample }));

  /** Everything the old key protected can never be read again, so it goes, and each channel's log says how much. */
  function renewKey(): Seal {
    const next = createSeal(dataDir);
    for (const { channel, events } of batches.counts()) trail.add(channels.need(channel), { at: now(), effect: "lost", why: KEY_LOST, count: events });
    db.exec("DELETE FROM batches; DELETE FROM subjects; DELETE FROM missed; DELETE FROM receipts");
    channels.forgetSecrets();
    check.set.run(next.ref("check"));
    return next;
  }

  /** One outcome in the file. `repeat` tells apart the items of one body that share an id. */
  function put(channel: Channel, { event, subject, effect }: Outcome, repeat: number, cancelled: string[]): Applied["results"][number] {
    const at = now(), ref = subject && sealed().ref("subject", channel.id, subject.key);
    const node = "node" in effect ? effect.node ?? null : null;
    const answer = (kind: TrailLine["effect"], why: string | null, more: Partial<TrailLine> = {}) => {
      trail.add(channel, { at, effect: kind, why, node, subject: ref, ...more });
      return { effect: kind, why };
    };
    if (!event) return answer(effect.is, effect.is === "unexpected" ? effect.what : effect.is === "ignored" ? effect.why : null);
    const again = receipts.repeated(channel.id, sealed().ref("event", channel.id, event.type ?? "", event.id, String(repeat)), at);
    const ends = effect.is === "state" && (effect.set === "silenced" || effect.set === "closed");
    if (again && !ends) return answer("ignored", "repeated");
    if (subject && ref) subjects.write(channel.id, ref, again && subject.before ? { ...subject.before, status: subject.after.status } : subject.after, idleMs(channel.flow, subject.node), at);
    if (ref && ends) {
      cancelled.push(...present(batches.drop(channel.id, ref)));
      if (effect.set === "closed") subjects.unmiss(channel.id, ref);
    }
    if (effect.is !== "wake") return answer(effect.is, again ? "repeated" : effect.is === "unexpected" ? effect.what : effect.is === "ignored" ? effect.why : null);
    if (channel.state === "paused") {
      subjects.miss(channel.id, ref, 1, at);
      return answer("ignored", "paused", { slot: effect.slot });
    }
    if (channel.state === "watching") return answer("would-wake", null, { slot: effect.slot });
    const fields = noticeFields(effect.fields, graphOf(channel.flow, channelLists).fields, event.fields);
    const added = batches.add({ channel: channel.id, subject: ref, node: effect.node, slot: effect.slot }, effect.waitMs, { type: event.type, at: event.at, fields }, at);
    if (added.cancelled !== null) cancelled.push(added.cancelled);
    return answer("wake", null, { slot: effect.slot, bytes: added.chars });
  }

  return {
    get keyLost() { return seal === null; },
    list: channels.list,
    get: channels.get,
    create: (revision) => transaction(() => channels.need(channels.create(revision, now()))),
    revise: (id, expectedRevision, revision) => transaction(() => {
      channels.revise(id, expectedRevision, revision, now());
      batches.recheck(id, now());
      return channels.need(id);
    }),
    revisions: channels.revisions,
    setState(id, state, reason) {
      const cancelled = transaction(() => {
        channels.need(id);
        if (state !== "paused" && (!seal || !channels.sealed(id, "secret"))) refuse(409, "Give this channel a secret before turning it on.");
        channels.setState(id, state, state === "paused" ? reason ?? null : null);
        if (state !== "paused") rows.dropSamples.run(id);
        if (state === "on" || !seal) return [];
        const dropped = batches.drop(id);
        for (const { subject, events, since } of dropped) subjects.miss(id, subject, events, since);
        return present(dropped);
      });
      if (state !== "on") file.erased();
      return { channel: channels.need(id), cancelled };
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
    apply(id, decide) {
      const cancelled: string[] = [];
      const results = transaction(() => {
        const channel = channels.need(id), key = sealed();
        if (channel.state === "draft") refuse(409, "This channel is not on.");
        const { outcomes, omitted } = decide({ now: now(), subject: (subject) => subjects.read(id, key.ref("subject", id, subject), now()) });
        const seen = new Map<string, number>();
        const all = outcomes.map((outcome) => {
          const same = JSON.stringify([outcome.event?.type, outcome.event?.id]), repeat = seen.get(same) ?? 0;
          seen.set(same, repeat + 1);
          return put(channel, outcome, repeat, cancelled);
        });
        if (omitted) trail.add(channel, { at: now(), effect: "ignored", why: "too-many-items", count: omitted });
        return all;
      });
      if (results.some(({ effect }) => effect === "state")) file.erased();
      return { results, cancelled };
    },
    due() {
      const ready = unqueued, held: ReadyBatch[] = [];
      unqueued = [];
      if (!seal) return { ready, held };
      transaction(() => {
        const at = now();
        for (const { id, channel: owner, subject, node, slot, status } of batches.due(at)) {
          const channel = channels.need(owner), batch: ReadyBatch = { id, channel: owner, subject, node, slot };
          const state = subject === null ? null : subjects.read(owner, subject, at)?.status;
          if (state === "silenced" || state === "closed") { batches.remove(id); trail.add(channel, { at, effect: "ignored", why: state, node, slot, subject }); continue; }
          const full = receipts.full(owner, slot, { perMinute: (optionOf(channel.flow, node, "perMinute") ?? DEFAULT_PER_MINUTE) as number, perDay: channel.flow.perDay ?? DEFAULT_PER_DAY }, at);
          if (full) {
            batches.hold(id, full.until);
            if (status !== "held") { held.push(batch); trail.add(channel, { at, effect: "held", why: full.why, node, slot, subject }); }
            continue;
          }
          batches.release(id, at);
          receipts.release(owner, slot, at);
          trail.add(channel, { at, effect: "sent", node, slot, subject });
          ready.push(batch);
        }
      });
      return { ready, held };
    },
    nextDue: () => (unqueued.length ? now() : batches.next()),
    queued(batch, run) { if (!batches.queued(batch, run)) refuse(409, "This batch is not waiting for a run."); },
    start: (id) => transaction(() => {
      const started = batches.start(id);
      if (!started) return null;
      const { batch: { channel, subject }, events, omitted } = started;
      return { events, omitted, missed: subject === null ? null : subjects.unmiss(channel, subject) };
    }),
    done(batch) { batches.remove(batch); file.erased(); },
    missed: subjects.missed,
    collect: (id, { body, header, headers }) => transaction(() => {
      const channel = channels.need(id), at = now();
      if (channel.state !== "draft") refuse(409, "This channel takes its events now.");
      rows.oldSamples.run(at - SAMPLE_KEEP_MS);
      const kept = samplesOf(id);
      if (kept.reduce((sum, { sample }) => sum + sample.events, 0) >= MAX_SAMPLE_EVENTS) return;
      const type = takenType(channel.flow.nodes.find((node) => node.type === "source")!, { body, header }), fresh = sampleOf(body, headers), last = kept.find((one) => one.type === type)?.sample;
      rows.putSample.run(id, type ?? "", JSON.stringify(last ? joinSamples(last, fresh) : fresh), at);
    }),
    samples: samplesOf,
    forgetSamples: (id) => { rows.dropSamples.run(id); },
    trail: (id, limit = 100) => trail.last(id, limit),
    sweep: () => transaction(() => {
      const at = now(), closed = subjects.closeIdle(at);
      rows.oldSamples.run(at - SAMPLE_KEEP_MS);
      subjects.prune(at - KEEP_MS);
      trail.prune(at - KEEP_MS);
      receipts.prune(at);
      return { closed };
    }),
    delete(id, what) {
      const cancelled = transaction(() => {
        channels.need(id);
        const runs = present(batches.drop(id));
        if (what === "channel") channels.remove(id);
        // The notices already sent still count for the limits.
        else for (const table of ["batches", "subjects", "missed", "receipts", "trail", "samples"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(id);
        return runs;
      });
      file.erased();
      return { cancelled };
    },
    close: () => db.close(),
  };
}
