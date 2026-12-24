import type { DatabaseSync } from "node:sqlite";

import type { ChannelTrailPage, ChannelView } from "../../shared/event-channel-view.ts";

export interface TrailLine {
  at: number;
  effect: "wake" | "would-wake" | "state" | "ignored" | "unexpected" | "held" | "sent" | "lost" | "poll-failed" | "paused";
  why: string | null;
  node: string | null;
  slot: string | null;
  /** The origin of an event from inside, by its name in the registry; null: from outside. */
  signal: string | null;
  /** A keyed reference, never the key itself. */
  subject: string | null;
  bytes: number;
  count: number;
}

/** What a channel did, without a single value of an event. */
export function trailRows(db: DatabaseSync) {
  const add = db.prepare("INSERT INTO trail (channel, at, effect, why, signal, node, slot, subject, bytes, count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const last = db.prepare("SELECT at, effect, why, signal, node, slot, subject, bytes, count FROM trail WHERE channel = ? ORDER BY id DESC LIMIT ?");
  const page = db.prepare("SELECT id, at, effect, why, signal, count FROM trail WHERE channel = ? AND id < ? ORDER BY id DESC LIMIT ?");
  const totals = db.prepare("SELECT effect, SUM(count) AS count FROM trail WHERE channel = ? AND at > ? GROUP BY effect");
  const held = db.prepare("SELECT why FROM trail WHERE channel = ? AND at > ? AND effect = 'held' ORDER BY id DESC LIMIT 1");
  const prune = db.prepare("DELETE FROM trail WHERE at < ?");
  return {
    add(channel: { id: string; log: boolean }, line: Pick<TrailLine, "at" | "effect"> & Partial<TrailLine>): void {
      if (channel.log) add.run(channel.id, line.at, line.effect, line.why ?? null, line.signal ?? null, line.node ?? null, line.slot ?? null, line.subject ?? null, line.bytes ?? 0, line.count ?? 1);
    },
    last: (channel: string, limit: number) => (last.all(channel, limit) as unknown as TrailLine[]).map((line) => ({ ...line })),
    /** Newest first, from before the line `before`; null: from the newest. What a person's screen gets. */
    page(channel: string, before: number | null, limit: number): ChannelTrailPage {
      const lines = page.all(channel, before ?? Number.MAX_SAFE_INTEGER, limit + 1) as unknown as ChannelTrailPage["lines"];
      return { lines: lines.slice(0, limit).map((line) => ({ ...line })), more: lines.length > limit };
    },
    since(channel: string, at: number): NonNullable<ChannelView["day"]> {
      const by = new Map((totals.all(channel, at) as { effect: string; count: number }[]).map(({ effect, count }) => [effect, count]));
      const last = held.get(channel, at) as { why: NonNullable<ChannelView["day"]>["heldWhy"] } | undefined;
      return { woke: by.get("wake") ?? 0, wouldWake: by.get("would-wake") ?? 0, ignored: by.get("ignored") ?? 0, held: by.get("held") ?? 0, heldWhy: last?.why ?? null };
    },
    prune: (before: number) => { prune.run(before); },
  };
}
