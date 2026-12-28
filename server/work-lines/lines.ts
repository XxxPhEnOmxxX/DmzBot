// The lines of work of a server (ADR 0034): one for each bot and key, with the conversations that are its sessions. What
// is isolated belongs to the line, so this registry is what says which conversations share it.
import { randomUUID } from "node:crypto";

import type { LineOrigin, LineOutcome } from "../../shared/work-lines.ts";
import type { OperatorKey } from "../../shared/bot-operators.ts";
import { openWorkLinesDb } from "./db.ts";
import { type KeptLineEvent, type LineEvent, openLineEvents } from "./operation.ts";
import type { SessionState, StateWords } from "./session-state.ts";

export type { LineOrigin } from "../../shared/work-lines.ts";
export type Outcome = LineOutcome;

export interface LineKey {
  bot: string;
  origin: LineOrigin;
  /** Where the key comes from: a channel's id, for one. The same key in two sources is two keys. */
  source: string;
  /** Null: a line of its own at every call. */
  ref: string | null;
}
/** `label`: what the configuration calls this kind of line. */
export type NamedKey = LineKey & { label?: string };
export interface Line extends LineKey { id: string; label: string | null; createdAt: number }
export interface LineHold { pausedAt: number | null; takenBy: string | null; takenAt: number | null }
export interface LineSession {
  thread: string;
  /** The session that passed the conversation to this one. */
  from: string | null;
  openedAt: number;
  endedAt: number | null;
  outcome: Outcome | null;
  /** The line it was handed over to. */
  to: string | null;
  /** The line where its work entered, when another bot handed it on: the first one, however far. That line may be gone. */
  rootLine: string | null;
}
/** Where work of a line went. `line` null: into a conversation of no line of its own, where `work` says which it is. */
export interface HandedSession { thread: string; line: string | null; work?: string; room?: true }

/** What a channel's keyed reference looks like (event-channels/seal.ts). */
const KEYED = /^[\w-]{43}$/;
const FROM_OUTSIDE: ReadonlySet<LineOrigin> = new Set(["item", "contact", "group"]);

export function openWorkLines(dataDir: string, { now = Date.now }: { now?: () => number } = {}) {
  const { db, transaction } = openWorkLinesDb(dataDir);
  const events = openLineEvents(db, now);
  const LINE = "id, bot, origin, source, ref, label, created_at AS createdAt";
  const rows = {
    keyed: db.prepare(`SELECT ${LINE} FROM lines WHERE bot = ? AND origin = ? AND source = ? AND ref = ?`),
    one: db.prepare(`SELECT ${LINE} FROM lines WHERE id = ?`),
    add: db.prepare("INSERT INTO lines (id, bot, origin, source, ref, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    arrivedBy: db.prepare("SELECT arrived_by AS channel FROM lines WHERE id = ?"),
    setArrivedBy: db.prepare("UPDATE lines SET arrived_by = ? WHERE id = ?"),
    label: db.prepare("UPDATE lines SET label = ? WHERE id = ?"),
    ofThread: db.prepare(`SELECT ${LINE.replace("id,", "lines.id,")} FROM lines JOIN sessions ON sessions.line = lines.id WHERE sessions.thread = ?`),
    ofBot: db.prepare(`SELECT ${LINE} FROM lines WHERE bot = ? ORDER BY rowid`),
    // A person's and a room's stay for as long as the bot does: they still exist, and what names the line would lose it.
    drop: db.prepare("DELETE FROM lines WHERE id = ? AND origin NOT IN ('person', 'room') AND NOT EXISTS (SELECT 1 FROM sessions WHERE sessions.line = lines.id)"),
    dropBot: db.prepare("DELETE FROM lines WHERE bot = ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE sessions.line = lines.id)"),
    open: db.prepare("INSERT INTO sessions (thread, line, came_from, opened_at, root_line) VALUES (?, ?, ?, ?, ?)"),
    end: db.prepare("UPDATE sessions SET ended_at = ?, outcome = ?, to_line = ? WHERE thread = ? AND ended_at IS NULL"),
    forget: db.prepare("DELETE FROM sessions WHERE thread = ? RETURNING line"),
    from: db.prepare("SELECT thread, line FROM sessions WHERE root_line = ? ORDER BY rowid"),
    roots: db.prepare("SELECT DISTINCT root_line AS root FROM sessions WHERE line = ? AND root_line IS NOT NULL AND root_line <> line"),
    left: db.prepare("SELECT DISTINCT line FROM sessions WHERE root_line = ? AND NOT EXISTS (SELECT 1 FROM sessions AS other WHERE other.line = sessions.line AND (other.root_line IS NULL OR other.root_line IN (SELECT id FROM lines)))"),
    into: db.prepare("INSERT OR IGNORE INTO handed_into (root_line, thread, work, room, at) VALUES (?, ?, ?, ?, ?)"),
    intoFrom: db.prepare("SELECT thread, work, room FROM handed_into WHERE root_line = ? ORDER BY rowid"),
    forgetInto: db.prepare("DELETE FROM handed_into WHERE thread = ?"),
    state: db.prepare("SELECT status, blocked, stale, words, at FROM states WHERE thread = ?"),
    // One that ended keeps how it ended.
    facts: db.prepare("INSERT INTO states (thread, status, blocked, stale, at) SELECT thread, ?2, ?3, coalesce(?4, 0), ?5 FROM sessions WHERE thread = ?1 AND ended_at IS NULL ON CONFLICT (thread) DO UPDATE SET status = excluded.status, blocked = excluded.blocked, stale = coalesce(?4, stale), at = excluded.at"),
    words: db.prepare("UPDATE states SET words = ?, stale = 0, at = ? WHERE thread = ?"),
    closeState: db.prepare("UPDATE states SET status = ?, blocked = NULL, at = ? WHERE thread = ?"),
    stopped: db.prepare("UPDATE states SET status = 'waiting', stale = 1 WHERE status = 'working'"),
    hold: db.prepare("SELECT paused_at AS pausedAt, taken_by AS takenBy, taken_at AS takenAt FROM holds WHERE line = ?"),
    setHold: db.prepare("INSERT INTO holds (line, paused_at, taken_by, taken_at) VALUES (?, ?, ?, ?) ON CONFLICT (line) DO UPDATE SET paused_at = excluded.paused_at, taken_by = excluded.taken_by, taken_at = excluded.taken_at"),
    dropHold: db.prepare("DELETE FROM holds WHERE line = ?"),
    heldAt: db.prepare("SELECT held_at AS at FROM lines WHERE id = ?"),
    setHeldAt: db.prepare("UPDATE lines SET held_at = ? WHERE id = ?"),
    session: db.prepare("SELECT thread, came_from AS \"from\", opened_at AS openedAt, ended_at AS endedAt, outcome, to_line AS \"to\", root_line AS rootLine FROM sessions WHERE thread = ?"),
    openOutside: db.prepare("SELECT sessions.thread, sessions.line FROM sessions JOIN lines ON lines.id = sessions.line WHERE ended_at IS NULL AND origin NOT IN ('person', 'room') ORDER BY sessions.rowid"),
    heldLines: db.prepare("SELECT line FROM holds ORDER BY rowid"),
    sessions: db.prepare("SELECT thread, came_from AS \"from\", opened_at AS openedAt, ended_at AS endedAt, outcome, to_line AS \"to\", root_line AS rootLine FROM sessions WHERE line = ? ORDER BY rowid"),
  };
  const lineOf = (row: unknown): Line | null => row ? { ...(row as Line) } : null;
  const lineOfThread = (thread: string): Line | null => lineOf(rows.ofThread.get(thread));

  function find({ bot, origin, source, ref, label }: NamedKey): Line {
    // Security: the key itself is never written, nor said back.
    if (ref !== null && FROM_OUTSIDE.has(origin) && !KEYED.test(ref)) throw new Error("A line from outside takes a keyed reference, never the key itself.");
    const found = ref === null ? null : lineOf(rows.keyed.get(bot, origin, source, ref)), named = label ?? null;
    if (found) {
      if (found.label !== named) rows.label.run(named, found.id);
      return { ...found, label: named };
    }
    const line: Line = { id: randomUUID(), bot, origin, source, ref, label: named, createdAt: now() };
    rows.add.run(line.id, bot, origin, source, ref, named, line.createdAt);
    return line;
  }

  return {
    /** The line of this key, made at its first use. `label` is the kind the configuration gives it now. */
    lineFor: (key: NamedKey): Line => transaction(() => find(key)),
    /** `lineFor` and `openSession` in one write, so a stop leaves no line without a session. A conversation that already is
     * a session keeps its line. */
    startSession: (key: NamedKey, thread: string, from?: string, root?: string): Line => transaction(() => {
      const has = lineOfThread(thread);
      if (has) return has;
      const line = find(key);
      rows.open.run(thread, line.id, from ?? null, now(), root ?? null);
      events.record({ line: line.id, kind: "opened", thread });
      return line;
    }),
    line: (id: string): Line | null => lineOf(rows.one.get(id)),
    /** The line of this key if it has one: none is made. */
    lineAt: ({ bot, origin, source, ref }: LineKey): Line | null => (ref === null ? null : lineOf(rows.keyed.get(bot, origin, source, ref))),
    /** Null: nothing holds it. */
    holdOf: (line: string): LineHold | null => { const row = rows.hold.get(line); return row ? { ...(row as unknown as LineHold) } : null; },
    setHold(line: string, { pausedAt, takenBy, takenAt }: LineHold): void {
      transaction(() => {
        if (pausedAt === null && takenBy === null) rows.dropHold.run(line); else rows.setHold.run(line, pausedAt, takenBy, takenAt);
        rows.setHeldAt.run(now(), line);
      });
    },
    /** When what holds it last changed; 0: never. */
    heldAt: (line: string): number => (rows.heldAt.get(line) as { at: number | null } | undefined)?.at ?? 0,
    heldLines: (): string[] => rows.heldLines.all().map((row) => String(row.line)),
    /** The channel its last message came in by; null: none was told. */
    arrivedBy: (line: string): string | null => (rows.arrivedBy.get(line) as { channel: string | null } | undefined)?.channel ?? null,
    setArrivedBy(line: string, channel: string): void { rows.setArrivedBy.run(channel, line); },
    lineOfThread,
    linesOf: (bot: string): Line[] => rows.ofBot.all(bot).map((row) => lineOf(row)!),
    sessionOf: (thread: string): LineSession | null => { const row = rows.session.get(thread); return row ? { ...(row as unknown as LineSession) } : null; },
    /** The open sessions of every line but a person's or a room's. */
    openFromOutside: (): { thread: string; line: string }[] => (rows.openOutside.all() as { thread: string; line: string }[]).map((row) => ({ ...row })),
    /** Oldest first. */
    sessionsOf: (line: string): LineSession[] => (rows.sessions.all(line) as unknown as LineSession[]).map((row) => ({ ...row })),
    /** Every conversation the work of this line was handed on to, open or ended, at any depth. */
    sessionsFrom: (root: string): HandedSession[] => [
      ...(rows.from.all(root) as unknown as { thread: string; line: string }[]).map((row) => ({ ...row })),
      ...(rows.intoFrom.all(root) as unknown as { thread: string; work: string; room: number }[]).map(({ thread, work, room }): HandedSession => ({ thread, line: null, work, ...(room ? { room: true } : {}) })),
    ],
    /** Work of the line went into a conversation that is no session of it. */
    handedInto(root: string, thread: string, work: string, room: boolean): void { rows.into.run(root, thread, work, Number(room), now()); },
    /** The other lines whose work this one has some of. */
    rootsOf: (line: string): string[] => rows.roots.all(line).map(({ root }) => String(root)),
    /** Once this one is gone: the lines with nothing but work handed on from lines that are gone too. */
    leftBy: (root: string): string[] => rows.left.all(root).map(({ line }) => String(line)),
    /** `from`: the session, of another bot, that passed the conversation to this one. `root`: the line where its work entered. Asked again for the same line, it changes nothing. */
    openSession(line: string, thread: string, from?: string, root?: string): void {
      transaction(() => {
        const has = lineOfThread(thread);
        if (has?.id === line) return;
        if (has) throw new Error("This conversation is already a session of another line.");
        if (!rows.one.get(line)) throw new Error("There is no such line of work.");
        rows.open.run(thread, line, from ?? null, now(), root ?? null);
        events.record({ line, kind: "opened", thread });
      });
    },
    /** `to`: the line that goes on, when it is handed over. `by`: who ended it, when someone did. The first outcome of a session stays. */
    endSession(thread: string, outcome: Outcome, to?: string, by?: OperatorKey): void {
      if ((outcome === "handed-over") !== (to !== undefined)) throw new Error("Only a session that is handed over has a destination line, and it always has one.");
      transaction(() => {
        if (!rows.end.run(now(), outcome, to ?? null, thread).changes) {
          // Stopping its turn may have ended it just before, with nobody's name.
          if (by !== undefined) events.doneBy(thread, outcome, by);
          return;
        }
        rows.closeState.run(outcome === "handed-over" ? "done" : outcome, now(), thread);
        events.record({ line: lineOfThread(thread)!.id, kind: outcome, thread, ...(to === undefined ? {} : { to }), ...(by === undefined ? {} : { actor: by }) });
      });
    },
    /** Null before its first turn, and in a conversation of no line. */
    stateOf(thread: string): SessionState | null {
      const row = rows.state.get(thread) as { status: SessionState["status"]; blocked: SessionState["blocked"]; stale: number; words: string; at: number } | undefined;
      return row ? { ...(JSON.parse(row.words) as StateWords), status: row.status, blocked: row.blocked, stale: row.stale === 1, at: row.at } : null;
    },
    /** Where an open session stands. `stale` left out: as it was. */
    stateFacts(thread: string, { status, blocked, stale }: Pick<SessionState, "status" | "blocked"> & { stale?: boolean }): void {
      const before = rows.state.get(thread) as { status: SessionState["status"] } | undefined;
      const { changes } = rows.facts.run(thread, status, blocked, stale === undefined ? null : Number(stale), now());
      if (changes && status === "working" && before?.status !== "working") events.record({ line: lineOfThread(thread)!.id, kind: "working", thread });
    },
    /** Its words, up to date again; also of a session that ended meanwhile. */
    stateWords(thread: string, { goal, done, pending }: StateWords): void { rows.words.run(JSON.stringify({ goal, done, pending }), now(), thread); },
    /** At a start: no turn runs, and what one cut by the stop did is in no state. */
    stoppedStates(): void { rows.stopped.run(); },
    /** A deleted conversation. `lineGone`: the line that had no other, and went with it. */
    forgetThread(thread: string): { lineGone: string | null } {
      return transaction(() => {
        rows.forgetInto.run(thread);
        const row = rows.forget.get(thread) as { line: string } | undefined;
        return { lineGone: row && rows.drop.run(row.line).changes ? row.line : null };
      });
    },
    /** A line that has no conversation, which a stop halfway leaves; one that has any stays. */
    forgetEmpty(line: string): void { rows.drop.run(line); },
    /** A deleted bot, once its conversations were forgotten. */
    forgetBot(bot: string): void { rows.dropBot.run(bot); },
    /** For what someone does to a line, which nothing else here tells of. */
    recordLine: (event: LineEvent): void => events.record(event),
    /** What happened to this bot's lines, oldest first, for as long as it is kept. */
    eventsOf: (bot: string): KeptLineEvent[] => events.ofBot(bot),
    close(): void { if (db.isOpen) db.close(); },
  };
}

export type WorkLines = ReturnType<typeof openWorkLines>;
