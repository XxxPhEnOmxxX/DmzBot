// The demands live beside the executions in runtime.db: opening one and starting its turn commit or fail together.
import { randomInt } from "node:crypto";
import type { SQLInputValue } from "node:sqlite";
import { z } from "zod";

import {
  CLOSED_STATUSES, DEMAND_EVENT_KINDS, DEMAND_LIMITS, DEMAND_OWERS, DEMAND_REASONS, DEMAND_STATUSES, isClosed, isFollowed, REQUESTER_KINDS,
  type Demand, type DemandActor, type DemandEvent, type DemandEventInput, type DemandLink, type DemandLinkKind, type DemandPatch,
  type NewDemand,
} from "../../shared/demands.ts";
import { timeBlocking } from "../perf/loop-stalls.ts";
import type { RuntimeStore } from "../runtime/store.ts";

/** How long a closed demand is kept, like the executions it had (runtime-coordinator.ts). */
export const CLOSED_KEPT_MS = 30 * 24 * 60 * 60_000;

const time = z.number().int().nonnegative();

const demandSchema = z.object({
  id: z.string().min(1),
  line: z.string().min(1).nullable(),
  owner: z.string().min(1).nullable(),
  unit: z.string().min(1).nullable(),
  requester: z.object({ kind: z.enum(REQUESTER_KINDS), ref: z.string() }),
  origin: z.object({
    kind: z.enum(["person", "routine", "outside"]),
    source: z.enum(["chat", "routine", "webhook", "relay", "external_runtime", "guest", "peer", "api"]),
    ref: z.string().optional(),
    quote: z.string().optional(),
    onBehalfOf: z.string().optional(),
  }),
  rootLine: z.object({ origin: z.enum(["person", "room", "item", "contact", "group"]), id: z.string().min(1).nullable() }).nullable().optional(),
  run: z.object({ id: z.string().min(1), thread: z.string().min(1).optional(), unconfirmed: z.literal(true).optional() }).optional(),
  automation: z.string().min(1).optional(),
  raised: z.object({ bot: z.string().min(1), cause: z.enum([...DEMAND_REASONS, "authorization"]), count: z.number().int().positive(), by: z.string().min(1).optional() }).optional(),
  owes: z.enum(DEMAND_OWERS),
  person: z.string().min(1).nullable(),
  title: z.string().max(DEMAND_LIMITS.title).refine(title => title.trim() !== "", { message: "must not be empty" }),
  need: z.string().max(DEMAND_LIMITS.need),
  note: z.string().max(DEMAND_LIMITS.note).optional(),
  label: z.string().max(DEMAND_LIMITS.label),
  status: z.enum(DEMAND_STATUSES),
  reason: z.enum(DEMAND_REASONS).nullable(),
  urgent: z.boolean(),
  dueAt: time.nullable(),
  nextCheckAt: time.nullable(),
  asked: z.number().int().nonnegative(),
  askedAt: time.nullable(),
  idleWakes: z.number().int().nonnegative(),
  quote: z.string().max(DEMAND_LIMITS.quote),
  evidence: z.string().max(DEMAND_LIMITS.evidence),
  answer: z.object({ by: z.enum(["person", "operator"]), text: z.string().max(DEMAND_LIMITS.answer) }).optional(),
  version: z.number().int().positive(),
  createdAt: time,
  updatedAt: time,
  closedAt: time.nullable(),
});

const ref = z.string().regex(/^[\w:.-]{1,200}$/, { message: "must be an id" });
const eventSchema = z.object({
  kind: z.enum(DEMAND_EVENT_KINDS),
  at: time,
  by: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("person"), ref }).strict(),
    z.object({ kind: z.literal("bot"), ref }).strict(),
    z.object({ kind: z.literal("server") }).strict(),
  ]),
}).strict();

/** What every demand must hold, whatever wrote it. */
export function demandProblems(d: Demand): string[] {
  const problems: string[] = [];
  const say = (wrong: boolean, problem: string) => { if (wrong) problems.push(problem); };
  say(isFollowed(d.status) && d.nextCheckAt === null, `${d.status} with no check date`);
  say(!isFollowed(d.status) && d.nextCheckAt !== null, `${d.status} with a check date`);
  say(isClosed(d.status) !== (d.closedAt !== null), `${d.status} with closedAt ${d.closedAt ?? "unset"}`);
  say(d.status === "active" && d.owes !== "bot", `active, owed by ${d.owes}`);
  say(d.status === "stalled" && d.reason === null, "stalled with no reason");
  say((d.owes === "person" || d.status === "authorization") && (d.owes !== "person" || d.person === null), "a person owes the step, and none is named");
  if (d.status === "unassigned") {
    say(d.unit === null, "unassigned and of no group");
    say(d.owner !== null, "unassigned with an owner");
  } else say(isFollowed(d.status) && d.owner === null, `${d.status} with no owner`);
  say((d.owner === null) !== (d.line === null), "an owner and a line come together");
  return problems;
}

export class DemandConflictError extends Error {
  constructor(id: string, given: number, current: number) {
    super(`runtime.db: demand ${id} is at version ${current}, not ${given}`);
    this.name = "DemandConflictError";
  }
}

export interface DemandFilter {
  /** Not closed; a stalled demand is open. */
  open?: boolean;
  owner?: string;
  line?: string;
  unit?: string;
  /** Asked by this person, or answered for by them. */
  person?: string;
  /** Due for a check by then, earliest first. */
  checkBy?: number;
  /** Of one of these bots, or of one of these groups and nobody's yet. */
  among?: { bots: readonly string[]; units: readonly string[] };
  /** Without what was asked and settled in one turn (rules.ts `isQuiet`). */
  shown?: true;
}

/** What the last change someone made replaced. `before` null: it made the demand. */
export interface DemandUndo { version: number; by: DemandActor; before: Demand | null; link?: DemandLink }

export interface WorkedDemand extends Pick<Demand, "id" | "label" | "status" | "createdAt" | "closedAt"> { runs: string[] }

export interface DemandStore {
  /** The caller names no id, version or stamp: the event's time is the demand's. */
  insert(demand: NewDemand, event: DemandEventInput): Demand;
  /** Throws DemandConflictError when `version` is no longer the current one. */
  update(id: string, version: number, patch: DemandPatch, event: DemandEventInput): Demand;
  get(id: string): Demand | undefined;
  /** Urgent first, then by due date, then by arrival; the closed ones, the last closed first. */
  list(filter: DemandFilter, page?: { limit: number; offset?: number }): Demand[];
  count(filter: DemandFilter): number;
  /** The earliest check later than this time; null when there is none. */
  nextCheckAfter(at: number): number | null;
  /** Oldest first. */
  events(id: string): DemandEvent[];
  /** The history row goes to `from`; a link already there changes nothing. */
  link(from: string, to: string, kind: DemandLinkKind, event: DemandEventInput): void;
  unlink(link: DemandLink, event: DemandEventInput): void;
  /** One for each demand, the last. Null takes it away. */
  keepUndo(id: string, undo: DemandUndo | null): void;
  undoOf(id: string): DemandUndo | undefined;
  /** Both directions. */
  linksOf(id: string): DemandLink[];
  /** `run` is the Assignment this demand is worked on in, and `thread` the conversation it runs in. */
  /** `woken`: the server woke the bot with it. */
  addRun(demand: string, run: string, thread: string, woken?: boolean): void;
  /** The server woke the bot with this execution, not a person nor an automation. */
  woke(run: string): boolean;
  demandsOfRun(run: string): Demand[];
  /** Oldest first. */
  runsOf(id: string): string[];
  /** The conversations its executions ran in, the latest first. */
  threadsOf(id: string): string[];
  /** Its words were changed in this conversation, of another line: no execution of it runs there. */
  addHeard(id: string, thread: string): void;
  /** Empty: one that was deleted, and nothing says which. */
  heardIn(id: string): string[];
  /** A bot's open demands and those closed since then, each with its executions. */
  worked(owner: string, since: number): WorkedDemand[];
  /** Every turn begun in the conversations of those, by whatever execution, in order. */
  turnsBeside(owner: string, since: number): { run: string; bot: string; thread: string; at: number }[];
  /** Open and worked on in this conversation, the newest first. */
  openIn(thread: string): Demand[];
  /** Worked on in this conversation, which another bot took over, and gone on with by no demand yet. */
  passedOnIn(thread: string): Demand[];
  /** Whether something is owed in this conversation or in this line. */
  openFor(at: { line: string; thread: string }): boolean;
  /** When the last demand of either closed; 0: none did. */
  lastClosedFor(at: { line: string; thread: string }): number;
  /** Removes what closed before that time; an open demand is never pruned. */
  prune(before: number): number;
  /** A deleted conversation: what was worked on in no other goes with it. Returns how many went. */
  /** One that also ran elsewhere stays, without this conversation's id, the words that opened it here and its undo. */
  forgetThread(thread: string): number;
  forgetLine(line: string): number;
  forgetBot(bot: string): number;
}

const closedList = CLOSED_STATUSES.map(status => `'${status}'`).join(", ");
const OPEN = `status NOT IN (${closedList})`;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS demands (
    id TEXT PRIMARY KEY,
    line TEXT,
    owner TEXT,
    unit TEXT,
    person TEXT,
    requester_person TEXT,
    status TEXT NOT NULL,
    urgent INTEGER NOT NULL,
    due_at INTEGER,
    next_check_at INTEGER,
    created_at INTEGER NOT NULL,
    closed_at INTEGER,
    json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS demands_line ON demands(line);
  CREATE INDEX IF NOT EXISTS demands_owner ON demands(owner);
  CREATE INDEX IF NOT EXISTS demands_unit ON demands(unit) WHERE unit IS NOT NULL;
  CREATE INDEX IF NOT EXISTS demands_person ON demands(person) WHERE person IS NOT NULL;
  CREATE INDEX IF NOT EXISTS demands_requester_person ON demands(requester_person) WHERE requester_person IS NOT NULL;
  CREATE INDEX IF NOT EXISTS demands_check ON demands(next_check_at) WHERE next_check_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS demands_closed ON demands(closed_at) WHERE closed_at IS NOT NULL;
  CREATE TABLE IF NOT EXISTS demand_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    demand_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    kind TEXT NOT NULL,
    at INTEGER NOT NULL,
    by_kind TEXT NOT NULL,
    by_ref TEXT,
    status TEXT NOT NULL,
    owes TEXT NOT NULL,
    other_id TEXT
  );
  CREATE INDEX IF NOT EXISTS demand_events_demand ON demand_events(demand_id, id);
  CREATE TABLE IF NOT EXISTS demand_links (
    from_id TEXT NOT NULL,
    to_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    PRIMARY KEY (from_id, to_id, kind)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS demand_links_to ON demand_links(to_id);
  CREATE TABLE IF NOT EXISTS demand_runs (
    demand_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (demand_id, run_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS demand_runs_run ON demand_runs(run_id);
  CREATE INDEX IF NOT EXISTS demand_runs_thread ON demand_runs(thread_id);
  CREATE TABLE IF NOT EXISTS demand_wakes (
    run_id TEXT NOT NULL,
    demand_id TEXT NOT NULL,
    PRIMARY KEY (run_id, demand_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS demand_wakes_demand ON demand_wakes(demand_id);
  CREATE TABLE IF NOT EXISTS demand_heard (
    demand_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    PRIMARY KEY (demand_id, thread_id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS demand_undo (
    demand_id TEXT PRIMARY KEY,
    json TEXT NOT NULL
  ) WITHOUT ROWID;
`;

type Row = Record<string, unknown>;

// No letter or digit that reads as another one.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const newDemandId = (): string => `d${Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`;

function readDemand(row: Row): Demand {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(row.json));
  } catch (error) {
    throw new Error(`runtime.db: demand ${String(row.id)} holds invalid JSON (${String(error)})`);
  }
  const result = demandSchema.safeParse(parsed);
  if (!result.success) throw new Error(`runtime.db: demand ${String(row.id)} does not match the record schema: ${result.error.message}`);
  return result.data;
}

function readEvent(row: Row): DemandEvent {
  return {
    demand: String(row.demand_id), version: Number(row.version), kind: row.kind as DemandEvent["kind"], at: Number(row.at),
    by: (row.by_ref == null ? { kind: row.by_kind } : { kind: row.by_kind, ref: String(row.by_ref) }) as DemandActor,
    status: row.status as DemandEvent["status"], owes: row.owes as DemandEvent["owes"],
    ...(row.other_id == null ? {} : { other: String(row.other_id) }),
  };
}

function valid(demand: Demand): Demand {
  const result = demandSchema.safeParse(demand);
  if (!result.success) throw new Error(`demand ${demand.id} refused: ${result.error.message}`);
  const problems = demandProblems(result.data);
  if (problems.length > 0) throw new Error(`demand ${demand.id} refused: ${problems.join("; ")}`);
  return result.data;
}

export function openDemands(runtime: RuntimeStore): DemandStore {
  const { db } = runtime;
  db.exec(SCHEMA);

  const statements = {
    get: db.prepare("SELECT id, json FROM demands WHERE id = ?"),
    insert: db.prepare(`INSERT INTO demands (line, owner, unit, person, requester_person, status, urgent, due_at, next_check_at, created_at,
      closed_at, json, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    update: db.prepare(`UPDATE demands SET line = ?, owner = ?, unit = ?, person = ?, requester_person = ?, status = ?, urgent = ?, due_at = ?,
      next_check_at = ?, created_at = ?, closed_at = ?, json = ? WHERE id = ?`),
    event: db.prepare(`INSERT INTO demand_events (demand_id, version, kind, at, by_kind, by_ref, status, owes, other_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    nextCheck: db.prepare("SELECT min(next_check_at) AS at FROM demands WHERE next_check_at > ?"),
    events: db.prepare("SELECT * FROM demand_events WHERE demand_id = ? ORDER BY id"),
    link: db.prepare("INSERT OR IGNORE INTO demand_links (from_id, to_id, kind) VALUES (?, ?, ?)"),
    unlink: db.prepare("DELETE FROM demand_links WHERE from_id = ? AND to_id = ? AND kind = ?"),
    keepUndo: db.prepare("INSERT INTO demand_undo (demand_id, json) VALUES (?, ?) ON CONFLICT (demand_id) DO UPDATE SET json = excluded.json"),
    dropUndo: db.prepare("DELETE FROM demand_undo WHERE demand_id = ?"),
    undo: db.prepare("SELECT json FROM demand_undo WHERE demand_id = ?"),
    links: db.prepare("SELECT from_id, to_id, kind FROM demand_links WHERE from_id = ?1 OR to_id = ?1 ORDER BY from_id, to_id, kind"),
    addRun: db.prepare("INSERT OR IGNORE INTO demand_runs (demand_id, run_id, thread_id, at) VALUES (?, ?, ?, (SELECT count(*) FROM demand_runs WHERE demand_id = ?1))"),
    addWake: db.prepare("INSERT OR IGNORE INTO demand_wakes (run_id, demand_id) VALUES (?, ?)"),
    woke: db.prepare("SELECT 1 FROM demand_wakes WHERE run_id = ? LIMIT 1"),
    ofRun: db.prepare(`SELECT d.id, d.json FROM demand_runs r JOIN demands d ON d.id = r.demand_id WHERE r.run_id = ?
      ORDER BY d.created_at, d.rowid`),
    threads: db.prepare("SELECT thread_id FROM demand_runs WHERE demand_id = ? GROUP BY thread_id ORDER BY max(at) DESC"),
    runs: db.prepare("SELECT run_id FROM demand_runs WHERE demand_id = ? ORDER BY at"),
    openIn: db.prepare(`SELECT id, json FROM demands WHERE ${OPEN} AND id IN (SELECT demand_id FROM demand_runs WHERE thread_id = ?)
      ORDER BY created_at DESC, rowid DESC`),
    passedOnIn: db.prepare(`SELECT id, json FROM demands WHERE status = 'transferred' AND id IN (SELECT demand_id FROM demand_runs WHERE thread_id = ?)
      AND id NOT IN (SELECT to_id FROM demand_links WHERE kind = 'continues') ORDER BY created_at, rowid`),
    openFor: db.prepare(`SELECT 1 FROM demands WHERE ${OPEN} AND (line = ?1 OR id IN (SELECT demand_id FROM demand_runs WHERE thread_id = ?2)) LIMIT 1`),
    lastClosedFor: db.prepare("SELECT max(closed_at) AS at FROM demands WHERE line = ?1 OR id IN (SELECT demand_id FROM demand_runs WHERE thread_id = ?2)"),
    onlyIn: db.prepare(`SELECT DISTINCT demand_id AS id FROM demand_runs r WHERE thread_id = ?1
      AND NOT EXISTS (SELECT 1 FROM demand_runs o WHERE o.demand_id = r.demand_id AND o.thread_id <> ?1)`),
    naming: db.prepare("SELECT id, json FROM demands WHERE instr(json, ?1) > 0 OR id IN (SELECT demand_id FROM demand_runs WHERE thread_id = ?1)"),
    undoNaming: db.prepare("DELETE FROM demand_undo WHERE instr(json, ?) > 0"),
    leaveThread: db.prepare("DELETE FROM demand_runs WHERE thread_id = ?"),
    closedBefore: db.prepare("SELECT id FROM demands WHERE closed_at < ?"),
    ofLine: db.prepare("SELECT id FROM demands WHERE line = ?"),
    ofBot: db.prepare("SELECT id FROM demands WHERE owner = ?"),
    worked: db.prepare(`SELECT d.id, d.status, d.created_at, d.closed_at, json_extract(d.json, '$.label') AS label,
      (SELECT json_group_array(run_id) FROM demand_runs WHERE demand_id = d.id) AS runs
      FROM demands d WHERE d.owner = ? AND (d.closed_at IS NULL OR d.closed_at >= ?) ORDER BY d.created_at, d.rowid`),
    turnsBeside: db.prepare(`SELECT a.id AS run, a.assignee_bot_id AS bot, a.assignee_thread_id AS thread, e.at FROM assignments a
      JOIN assignment_events e ON e.assignment_id = a.id AND e.kind = 'started'
      WHERE a.assignee_thread_id IN (SELECT r.thread_id FROM demand_runs r JOIN demands d ON d.id = r.demand_id
        WHERE d.owner = ? AND (d.closed_at IS NULL OR d.closed_at >= ?)) ORDER BY e.at, e.id`),
    keepsLeft: db.prepare("INSERT OR IGNORE INTO demand_heard SELECT DISTINCT demand_id, '' FROM demand_runs WHERE thread_id = ?"),
    leaveHeard: db.prepare("UPDATE OR REPLACE demand_heard SET thread_id = '' WHERE thread_id = ?"),
    addHeard: db.prepare("INSERT OR IGNORE INTO demand_heard (demand_id, thread_id) VALUES (?, ?)"),
    heardIn: db.prepare("SELECT thread_id FROM demand_heard WHERE demand_id = ? ORDER BY thread_id"),
    remove: ["DELETE FROM demand_events WHERE demand_id = ?1", "DELETE FROM demand_links WHERE from_id = ?1 OR to_id = ?1",
      "DELETE FROM demand_runs WHERE demand_id = ?1", "DELETE FROM demand_wakes WHERE demand_id = ?1", "DELETE FROM demand_undo WHERE demand_id = ?1", "DELETE FROM demand_heard WHERE demand_id = ?1", "DELETE FROM demands WHERE id = ?1"].map(sql => db.prepare(sql)),
  };

  const columns = (d: Demand): SQLInputValue[] => [
    d.line, d.owner, d.unit, d.person, d.requester.kind === "person" ? d.requester.ref : null, d.status, d.urgent ? 1 : 0, d.dueAt,
    d.nextCheckAt, d.createdAt, d.closedAt, JSON.stringify(d), d.id,
  ];
  const checkedEvent = (event: DemandEventInput): DemandEventInput => {
    const result = eventSchema.safeParse(event);
    if (!result.success) throw new Error(`demand history refused: ${result.error.message}`);
    return result.data;
  };
  const writeEvent = (d: Demand, event: DemandEventInput, other?: string) => {
    statements.event.run(d.id, d.version, event.kind, event.at, event.by.kind, event.by.kind === "server" ? null : event.by.ref,
      d.status, d.owes, other ?? null);
  };
  const get = (id: string): Demand | undefined => {
    const row = statements.get.get(id) as Row | undefined;
    return row && readDemand(row);
  };
  const existing = (id: string): Demand => {
    const demand = get(id);
    if (!demand) throw new Error(`runtime.db: demand ${id} does not exist`);
    return demand;
  };
  function chosen(filter: DemandFilter): { where: string; params: SQLInputValue[] } {
    const where: string[] = [], params: SQLInputValue[] = [];
    if (filter.open !== undefined) where.push(filter.open ? OPEN : `NOT (${OPEN})`);
    for (const column of ["owner", "line", "unit"] as const) {
      const value = filter[column];
      if (value !== undefined) { where.push(`${column} = ?`); params.push(value); }
    }
    if (filter.person !== undefined) { where.push("(person = ? OR requester_person = ?)"); params.push(filter.person, filter.person); }
    if (filter.checkBy !== undefined) { where.push("next_check_at <= ?"); params.push(filter.checkBy); }
    if (filter.among) {
      where.push("(owner IN (SELECT value FROM json_each(?)) OR (owner IS NULL AND unit IN (SELECT value FROM json_each(?))))");
      params.push(JSON.stringify(filter.among.bots), JSON.stringify(filter.among.units));
    }
    if (filter.shown) where.push(`NOT (status IN ('done', 'unconfirmed') AND json_extract(json, '$.version') = 2
      AND EXISTS (SELECT 1 FROM demand_runs WHERE demand_id = demands.id AND run_id NOT LIKE 'made:%'))`);
    return { where: where.length ? ` WHERE ${where.join(" AND ")}` : "", params };
  }
  const remove = (rows: unknown[]): number => {
    for (const row of rows as Row[]) for (const statement of statements.remove) statement.run(String(row.id));
    return rows.length;
  };

  return {
    insert(input, rawEvent) {
      return runtime.transaction(() => {
        const event = checkedEvent(rawEvent);
        let id = newDemandId();
        while (statements.get.get(id)) id = newDemandId();
        const demand = valid({ ...input, id, version: 1, createdAt: event.at, updatedAt: event.at, closedAt: isClosed(input.status) ? event.at : null });
        statements.insert.run(...columns(demand));
        writeEvent(demand, event);
        return demand;
      });
    },
    update(id, version, patch, rawEvent) {
      return runtime.transaction(() => {
        const event = checkedEvent(rawEvent);
        const current = existing(id);
        if (current.version !== version) throw new DemandConflictError(id, version, current.version);
        const status = patch.status ?? current.status;
        const demand = valid({ ...current, ...(patch.need === undefined || patch.need === current.need ? {} : { note: undefined }), ...patch, rootLine: current.rootLine, automation: current.automation, version: version + 1, updatedAt: event.at,
          closedAt: isClosed(status) ? current.closedAt ?? event.at : null });
        statements.update.run(...columns(demand));
        writeEvent(demand, event);
        return demand;
      });
    },
    get,
    list(filter, page) {
      const { where, params } = chosen(filter);
      const order = filter.checkBy !== undefined ? "next_check_at, created_at, rowid" : filter.open === false ? "closed_at DESC, rowid DESC" : "urgent DESC, due_at IS NULL, due_at, created_at, rowid";
      const sql = `SELECT id, json FROM demands${where} ORDER BY ${order}${page ? " LIMIT ? OFFSET ?" : ""}`;
      if (page) params.push(page.limit, page.offset ?? 0);
      return timeBlocking("runtimeReads", () => (db.prepare(sql).all(...params) as Row[]).map(readDemand));
    },
    count(filter) {
      const { where, params } = chosen(filter);
      return Number((db.prepare(`SELECT count(*) AS n FROM demands${where}`).get(...params) as { n: number }).n);
    },
    nextCheckAfter(at) {
      const { at: next } = statements.nextCheck.get(at) as { at: number | null };
      return next === null ? null : Number(next);
    },
    events(id) {
      return (statements.events.all(id) as Row[]).map(readEvent);
    },
    link(from, to, kind, rawEvent) {
      runtime.transaction(() => {
        const event = checkedEvent(rawEvent);
        if (from === to) throw new Error(`demand ${from} cannot be linked to itself`);
        const demand = existing(from);
        existing(to);
        if (statements.link.run(from, to, kind).changes > 0) writeEvent(demand, event, to);
      });
    },
    unlink({ from, to, kind }, rawEvent) {
      runtime.transaction(() => {
        const event = checkedEvent(rawEvent), demand = existing(from);
        if (statements.unlink.run(from, to, kind).changes > 0) writeEvent(demand, event, to);
      });
    },
    keepUndo(id, undo) {
      if (undo) statements.keepUndo.run(id, JSON.stringify(undo));
      else statements.dropUndo.run(id);
    },
    undoOf(id) {
      const row = statements.undo.get(id) as { json: string } | undefined;
      return row && JSON.parse(row.json) as DemandUndo;
    },
    linksOf(id) {
      return (statements.links.all(id) as Row[]).map(row =>
        ({ from: String(row.from_id), to: String(row.to_id), kind: row.kind as DemandLinkKind }));
    },
    addRun(demand, run, thread, woken = false) {
      existing(demand);
      statements.addRun.run(demand, run, thread);
      if (woken) statements.addWake.run(run, demand);
    },
    woke: (run) => statements.woke.get(run) !== undefined,
    demandsOfRun(run) {
      return (statements.ofRun.all(run) as Row[]).map(readDemand);
    },
    runsOf(id) {
      return (statements.runs.all(id) as Row[]).map(row => String(row.run_id));
    },
    threadsOf(id) {
      return (statements.threads.all(id) as Row[]).map(row => String(row.thread_id));
    },
    addHeard(id, thread) {
      existing(id);
      statements.addHeard.run(id, thread);
    },
    heardIn(id) {
      return (statements.heardIn.all(id) as Row[]).map(row => String(row.thread_id));
    },
    worked(owner, since) {
      return timeBlocking("runtimeReads", () => (statements.worked.all(owner, since) as Row[]).map((row) => ({
        id: String(row.id), label: String(row.label), status: row.status as Demand["status"], createdAt: Number(row.created_at),
        closedAt: row.closed_at === null ? null : Number(row.closed_at), runs: JSON.parse(String(row.runs)) as string[],
      })));
    },
    turnsBeside(owner, since) {
      return timeBlocking("runtimeReads", () => (statements.turnsBeside.all(owner, since) as Row[]).map((row) =>
        ({ run: String(row.run), bot: String(row.bot), thread: String(row.thread), at: Number(row.at) })));
    },
    openIn(thread) {
      return (statements.openIn.all(thread) as Row[]).map(readDemand);
    },
    passedOnIn(thread) {
      return (statements.passedOnIn.all(thread) as Row[]).map(readDemand);
    },
    openFor: ({ line, thread }) => statements.openFor.get(line, thread) !== undefined,
    lastClosedFor: ({ line, thread }) => (statements.lastClosedFor.get(line, thread) as { at: number | null }).at ?? 0,
    prune(before) {
      return runtime.transaction(() => remove(statements.closedBefore.all(before)));
    },
    forgetThread(thread) {
      return runtime.transaction(() => {
        const removed = remove(statements.onlyIn.all(thread));
        for (const demand of (statements.naming.all(thread) as Row[]).map(readDemand)) {
          const { ref, quote: _quote, ...origin } = demand.origin, { thread: at, ...run } = demand.run ?? { id: "" };
          const here = ref === thread;
          statements.update.run(...columns({
            ...demand, origin: here ? origin : demand.origin, quote: here ? "" : demand.quote, ...(at === thread ? { run } : {}),
          }));
          statements.dropUndo.run(demand.id);
        }
        statements.undoNaming.run(thread);
        // Security: that it ran in one that is gone stays known, for what was read there no longer is.
        statements.keepsLeft.run(thread);
        statements.leaveThread.run(thread);
        statements.leaveHeard.run(thread);
        return removed;
      });
    },
    forgetLine(line) {
      return runtime.transaction(() => remove(statements.ofLine.all(line)));
    },
    forgetBot(bot) {
      return runtime.transaction(() => remove(statements.ofBot.all(bot)));
    },
  };
}
