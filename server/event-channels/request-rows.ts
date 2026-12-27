import type { DatabaseSync } from "node:sqlite";

import type { ApprovalLine, FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelRevision } from "./diff.ts";

/** "collect" gives the channel its address and keeps only the shape of what arrives. */
export type TurnOnMode = "on" | "watch" | "collect";

export type RequestedChange =
  | { change: { flow: FlowDocument; slots: ChannelRevision["slots"]; log: boolean; unit?: string } }
  | { turnOn: TurnOnMode }
  | { delete: "channel" | "history" };

/** What a bot asked for and a person has not answered. It holds set-up only: no event, no secret. */
export interface ChannelRequest {
  id: string;
  channel: string;
  /** The revision it was asked over: any other one ends it. */
  revision: number;
  asks: RequestedChange;
  lines: ApprovalLine[];
  by: { person: string; bot: string; thread: string };
  /** Words that came through a messenger asked for it. */
  unconfirmed?: true;
  at: number;
}

export const REQUEST_KEEP_MS = 7 * 24 * 3_600_000;

type Row = { id: string; channel: string; revision: number; asks: string; lines: string; person: string; bot: string; thread: string; at: number; unconfirmed: number };
const request = ({ id, channel, revision, asks, lines, person, bot, thread, at, unconfirmed }: Row): ChannelRequest => ({ id, channel, revision, asks: JSON.parse(asks) as RequestedChange, lines: JSON.parse(lines) as ApprovalLine[], by: { person, bot, thread }, at, ...(unconfirmed === 1 ? { unconfirmed: true as const } : {}) });

export function requestRows(db: DatabaseSync) {
  const rows = {
    add: db.prepare("INSERT INTO requests (id, channel, revision, kind, asks, lines, person, bot, thread, at, unconfirmed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    replace: db.prepare("DELETE FROM requests WHERE channel = ? AND thread = ? AND kind = ?"),
    one: db.prepare("SELECT * FROM requests WHERE id = ? AND at > ?"),
    of: db.prepare("SELECT * FROM requests WHERE channel = ? AND at > ? ORDER BY at, rowid"),
    take: db.prepare("DELETE FROM requests WHERE id = ? AND at > ?"),
    end: db.prepare("DELETE FROM requests WHERE channel = ?"),
    prune: db.prepare("DELETE FROM requests WHERE at <= ?"),
  };
  return {
    /** The same conversation asking the same kind of thing again takes back what it asked before. */
    add({ id, channel, revision, asks, lines, by, at, unconfirmed }: ChannelRequest): void {
      const kind = Object.keys(asks)[0]!;
      rows.replace.run(channel, by.thread, kind);
      rows.add.run(id, channel, revision, kind, JSON.stringify(asks), JSON.stringify(lines), by.person, by.bot, by.thread, at, unconfirmed ? 1 : 0);
    },
    get(id: string, now: number): ChannelRequest | null { const row = rows.one.get(id, now - REQUEST_KEEP_MS) as Row | undefined; return row ? request(row) : null; },
    of: (channel: string, now: number): ChannelRequest[] => (rows.of.all(channel, now - REQUEST_KEEP_MS) as Row[]).map(request),
    take: (id: string, now: number): boolean => rows.take.run(id, now - REQUEST_KEEP_MS).changes === 1,
    end: (channel: string) => { rows.end.run(channel); },
    prune: (now: number) => { rows.prune.run(now - REQUEST_KEEP_MS); },
  };
}
