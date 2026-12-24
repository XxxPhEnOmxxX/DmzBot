// What the events a live channel ignored look like, so whoever set it up sees what it is missing. Privacy: names, kinds of
// value and how often each came, as in a sample (sample.ts), and never a value.
import type { DatabaseSync } from "node:sqlite";

import type { ChannelIgnoredGroup, ChannelIgnoredWhy } from "../../shared/event-channel-view.ts";
import { joinSamples, MAX_SAMPLE_EVENTS, type Sample, sampleOf } from "./sample.ts";

export const IGNORED_KEEP_MS = 86_400_000;
export const MAX_IGNORED_GROUPS = 20;

/** `type`: as the system wrote it; null when there is none. `headers`: names only. */
export interface IgnoredEvent { why: ChannelIgnoredWhy; type: string | null; body: unknown; headers?: readonly string[] }

/** Security: the type is the system's own word, so one that may be someone's data is not said. */
const plainType = (type: string): boolean => type.length <= 80 && /^[\w.:/-]+$/.test(type) && (type.match(/\d/g)?.length ?? 0) < 8;

export function ignoredRows(db: DatabaseSync) {
  const rows = {
    of: db.prepare("SELECT why, type, hidden, sample, at FROM ignored WHERE channel = ? AND at > ? ORDER BY at, rowid"),
    one: db.prepare("SELECT sample FROM ignored WHERE channel = ? AND why = ? AND type = ? AND hidden = ?"),
    count: db.prepare("SELECT count(*) AS count FROM ignored WHERE channel = ?"),
    put: db.prepare("INSERT INTO ignored (channel, why, type, hidden, sample, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (channel, why, type, hidden) DO UPDATE SET sample = excluded.sample"),
    old: db.prepare("DELETE FROM ignored WHERE channel = ? AND at <= ?"),
    prune: db.prepare("DELETE FROM ignored WHERE at <= ?"),
    forget: db.prepare("DELETE FROM ignored WHERE channel = ?"),
  };
  return {
    /** Inside the transaction that ignored it. A full group is only read. */
    note(channel: string, { why, type, body, headers }: IgnoredEvent, now: number): void {
      rows.old.run(channel, now - IGNORED_KEEP_MS);
      const hidden = type !== null && !plainType(type), named = hidden ? "" : type ?? "";
      const kept = rows.one.get(channel, why, named, Number(hidden)) as { sample: string } | undefined, last = kept && JSON.parse(kept.sample) as Sample;
      if (last ? last.events >= MAX_SAMPLE_EVENTS : (rows.count.get(channel) as { count: number }).count >= MAX_IGNORED_GROUPS) return;
      const fresh = sampleOf(body, headers);
      rows.put.run(channel, why, named, Number(hidden), JSON.stringify(last ? joinSamples(last, fresh) : fresh), now);
    },
    /** The oldest group first. */
    of: (channel: string, now: number): ChannelIgnoredGroup[] => (rows.of.all(channel, now - IGNORED_KEEP_MS) as { why: ChannelIgnoredWhy; type: string; hidden: number; sample: string; at: number }[])
      .map(({ why, type, hidden, sample, at }) => ({ why, type: type || null, hidden: hidden === 1, since: at, ...JSON.parse(sample) as Sample })),
    forget(channel: string): void { rows.forget.run(channel); },
    prune(now: number): void { rows.prune.run(now - IGNORED_KEEP_MS); },
  };
}
