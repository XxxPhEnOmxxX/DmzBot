import type { DatabaseSync } from "node:sqlite";

export interface TrailLine {
  at: number;
  effect: "wake" | "would-wake" | "state" | "ignored" | "unexpected" | "held" | "sent" | "lost" | "poll-failed" | "paused";
  why: string | null;
  node: string | null;
  slot: string | null;
  /** A keyed reference, never the key itself. */
  subject: string | null;
  bytes: number;
  count: number;
}

/** What a channel did, without a single value of an event. */
export function trailRows(db: DatabaseSync) {
  const add = db.prepare("INSERT INTO trail (channel, at, effect, why, node, slot, subject, bytes, count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const last = db.prepare("SELECT at, effect, why, node, slot, subject, bytes, count FROM trail WHERE channel = ? ORDER BY id DESC LIMIT ?");
  const prune = db.prepare("DELETE FROM trail WHERE at < ?");
  return {
    add(channel: { id: string; log: boolean }, line: Pick<TrailLine, "at" | "effect"> & Partial<TrailLine>): void {
      if (channel.log) add.run(channel.id, line.at, line.effect, line.why ?? null, line.node ?? null, line.slot ?? null, line.subject ?? null, line.bytes ?? 0, line.count ?? 1);
    },
    last: (channel: string, limit: number) => (last.all(channel, limit) as unknown as TrailLine[]).map((line) => ({ ...line })),
    prune: (before: number) => { prune.run(before); },
  };
}
