import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelRevision } from "./diff.ts";
import { validateFlow } from "./format.ts";
import { studioChanged } from "../studio/live.ts";

/** "watching": it decides, remembers and logs as if on, and wakes nobody. */
export type ChannelState = "draft" | "on" | "watching" | "paused";
export type SecretKind = "secret" | "token";

export interface Channel {
  id: string;
  author: string;
  state: ChannelState;
  pausedReason: string | null;
  /** It has had an address with a secret, or has asked its system. */
  connected: boolean;
  /** The last state a person approved was on, not only watching: a pause may go back to it. */
  wasOn: boolean;
  revision: number;
  /** The same object until the next revision, and frozen: the engine keeps what it built from it. */
  flow: FlowDocument;
  slots: ChannelRevision["slots"];
  log: boolean;
  /** The group it belongs to; absent: the organisation's. */
  unit?: string;
  /** Its content came through a messenger, and its author has not confirmed it on the web (host/automation-authority.ts). */
  unconfirmed?: true;
}

export interface NewRevision {
  flow: FlowDocument;
  slots: ChannelRevision["slots"];
  log: boolean;
  unit?: string | undefined;
  by: string;
  /** The approval card it came from. */
  card?: string;
  /** Whether its content now waits for its author on the web; absent: as it was. */
  unconfirmed?: boolean;
}

const KEPT_REVISIONS = 50;

export function refuse(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null) { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}

type ChannelRow = { id: string; author: string; state: ChannelState; paused_reason: string | null; connected: number; was_on: number; revision: number; unconfirmed: number };
type RevisionRow = { flow: string; slots: string; log: number; unit: string | null };
const ownedBy = (unit: string | null): { unit?: string } => (unit === null ? {} : { unit });

/** The channels as set up. Every write runs inside the store's transaction. */
export function channelRows(db: DatabaseSync) {
  const rows = {
    all: db.prepare("SELECT id FROM channels ORDER BY created_at, id"),
    one: db.prepare("SELECT id, author, state, paused_reason, connected, was_on, revision, unconfirmed FROM channels WHERE id = ?"),
    add: db.prepare("INSERT INTO channels (id, author, state, revision, created_at) VALUES (?, ?, 'draft', 1, ?)"),
    revision: db.prepare("SELECT flow, slots, log, unit FROM revisions WHERE channel = ? AND number = ?"),
    addRevision: db.prepare("INSERT INTO revisions (channel, number, flow, slots, log, unit, by, card, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    revisions: db.prepare("SELECT number, by, at, card FROM revisions WHERE channel = ? ORDER BY number DESC"),
    current: db.prepare("UPDATE channels SET revision = ? WHERE id = ?"),
    prune: db.prepare("DELETE FROM revisions WHERE channel = ? AND number <= ?"),
    state: db.prepare("UPDATE channels SET was_on = CASE ?1 WHEN 'paused' THEN was_on WHEN 'on' THEN 1 ELSE 0 END, state = ?1, paused_reason = ?2 WHERE id = ?3"),
    author: db.prepare("UPDATE channels SET author = ? WHERE id = ?"),
    unconfirmed: db.prepare("UPDATE channels SET unconfirmed = ? WHERE id = ?"),
    remove: db.prepare("DELETE FROM channels WHERE id = ?"),
    secrets: db.prepare("SELECT secret, token FROM channels WHERE id = ?"),
    connect: db.prepare("UPDATE channels SET connected = 1 WHERE id = ?"),
    setSecret: db.prepare("UPDATE channels SET secret = ?, connected = 1 WHERE id = ?"),
    setToken: db.prepare("UPDATE channels SET token = ? WHERE id = ?"),
  };
  const current = new Map<string, Pick<Channel, "revision" | "flow" | "slots" | "log" | "unit">>();

  function get(id: string): Channel | null {
    const row = rows.one.get(id) as ChannelRow | undefined;
    if (!row) return null;
    let kept = current.get(id);
    if (kept?.revision !== row.revision) {
      const { flow, slots, log, unit } = rows.revision.get(id, row.revision) as RevisionRow;
      kept = { revision: row.revision, flow: frozen(JSON.parse(flow) as FlowDocument), slots: frozen(JSON.parse(slots) as Channel["slots"]), log: log === 1, ...ownedBy(unit) };
      current.set(id, kept);
    }
    return { id, author: row.author, state: row.state, pausedReason: row.paused_reason, connected: row.connected === 1, wasOn: row.was_on === 1, ...(row.unconfirmed === 1 ? { unconfirmed: true as const } : {}), ...kept };
  }
  const need = (id: string): Channel => get(id) ?? refuse(404, "There is no such channel.");

  function write(id: string, number: number, { flow, slots, log, unit, by, card, unconfirmed }: NewRevision, now: number): void {
    const checked = validateFlow(flow);
    if (!checked.ok) refuse(400, checked.problems[0]?.message ?? "This flow is not valid.");
    rows.addRevision.run(id, number, JSON.stringify(flow), JSON.stringify(slots), log ? 1 : 0, unit ?? null, by, card ?? null, now);
    if (unconfirmed !== undefined) rows.unconfirmed.run(unconfirmed ? 1 : 0, id);
    studioChanged();
  }

  return {
    get, need,
    list: () => (rows.all.all() as { id: string }[]).map(({ id }) => need(id)),
    create(revision: NewRevision, now: number): string {
      const id = `ch_${randomBytes(12).toString("base64url")}`;
      rows.add.run(id, revision.by, now);
      write(id, 1, revision, now);
      return id;
    },
    revise(id: string, expected: number, revision: NewRevision, now: number): void {
      if (need(id).revision !== expected) refuse(409, "This channel changed since you opened it. Open it again and repeat the change.");
      write(id, expected + 1, revision, now);
      rows.current.run(expected + 1, id);
      rows.prune.run(id, expected + 1 - KEPT_REVISIONS);
    },
    /** As it was at this revision, while it is still kept. */
    contentAt(id: string, number: number): Pick<Channel, "flow" | "slots" | "log" | "unit"> | null {
      const row = rows.revision.get(id, number) as RevisionRow | undefined;
      return row ? { flow: JSON.parse(row.flow) as FlowDocument, slots: JSON.parse(row.slots) as Channel["slots"], log: row.log === 1, ...ownedBy(row.unit) } : null;
    },
    revisions: (id: string) => (rows.revisions.all(id) as { number: number; by: string; at: number; card: string | null }[]).map((row) => ({ ...row })),
    setState: (id: string, state: ChannelState, reason: string | null) => { rows.state.run(state, reason, id); studioChanged(); },
    setAuthor: (id: string, person: string) => { rows.author.run(person, id); },
    confirmed: (id: string) => { rows.unconfirmed.run(0, id); studioChanged(); },
    connect: (id: string) => { rows.connect.run(id); },
    remove(id: string) { rows.remove.run(id); current.delete(id); studioChanged(); },
    sealed: (id: string, kind: SecretKind): Uint8Array | null => (rows.secrets.get(id) as Record<SecretKind, Uint8Array | null> | undefined)?.[kind] ?? null,
    setSealed(id: string, kind: SecretKind, sealed: Uint8Array) { (kind === "secret" ? rows.setSecret : rows.setToken).run(sealed, id); },
    forgetSecrets: () => { db.exec("UPDATE channels SET secret = NULL, token = NULL"); },
  };
}
