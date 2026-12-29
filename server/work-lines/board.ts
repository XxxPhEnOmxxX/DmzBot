// What is under way behind a conversation with a bot (ADR 0034, item 3): which lines work, wait or are held, since when
// and for what. Security invariant: no title, request or answer is in it, so it may stand in every turn's prompt; what
// a line holds is read by a tool, which marks the turn (host/line-front.ts).
import type { BlockedBy } from "../../shared/work-lines.ts";
import { clean } from "../records-block.ts";
import type { Asker } from "./access.ts";
import type { Line, LineSession } from "./lines.ts";
import type { SessionState } from "./session-state.ts";

export const BOARD_LINES = 20, BOARD_BYTES = 1_500;
const LABEL_MAX = 30, SHORT = 8;

/** The start of an id, enough to tell the lines of one bot apart, and the sessions of one line. */
export const shortId = (id: string): string => id.slice(0, SHORT);
/** The one of these an id, or at least its short form, names; null for none or several. */
export function named<T>(all: readonly T[], idOf: (one: T) => string, asked: string): T | null {
  const id = asked.trim(), found = all.filter((one) => idOf(one) === id || (id.length >= SHORT && idOf(one).startsWith(id)));
  return found.length === 1 ? found[0]! : null;
}

/** A session's state as of now: work that waits for its turn says so, though no turn of it wrote that. */
export function stateNow(state: SessionState | null, waits: boolean): SessionState | null {
  if (!waits || state?.status === "working") return state;
  return state ? { ...state, status: "queued" } : { goal: "", done: [], pending: [], status: "queued", blocked: null, stale: false, at: 0 };
}

/** The one that says how a line stands, of its sessions' states with the latest first: at work, else waiting its turn. */
export const leading = (states: readonly SessionState[]): SessionState | undefined => states.find(({ status }) => status === "working") ?? states.find(({ status }) => status === "queued") ?? states[0];

/** Whether a session counts as under way: open, and working, waiting for its turn or stopped by something. */
export const underWay = (session: Pick<LineSession, "endedAt">, state: SessionState | null): boolean =>
  session.endedAt === null && state !== null && (state.status === "working" || state.status === "queued" || state.blocked !== null);

const WAITS_FOR: Record<Exclude<BlockedBy, "paused">, string> = { question: "waits for an answer", approval: "waits for an approval", limit: "stopped by a limit", failure: "failed" };

export interface BoardDeps {
  linesOf(botId: string): Line[];
  /** The ones they may read. */
  sessionsOf(line: Line, who: Asker): LineSession[];
  /** With `stateNow`. */
  stateOf(line: Line, thread: string): SessionState | null;
  shows(who: Asker, line: Line): boolean;
  heldNow(line: Line): "paused" | "taken" | null;
  /** The line of the conversation that asks. */
  ownLine(botId: string, thread: string): string | null;
  /** The conversation that line's person comes back to. */
  mainOf(line: Line): string | null;
}

export interface BoardRow { line: Line; at: number; status: string; blocked: boolean }

export const kindOf = ({ origin, label }: Pick<Line, "origin" | "label">): string => (label ? `${origin} "${clean(label, LABEL_MAX).replaceAll('"', "'")}"` : origin);
export const stamp = (at: number): string => `${new Date(at).toISOString().slice(0, 16)}Z`;

const HEAD = "\n\nWork under way behind this conversation, as DmzBot keeps it (id, kind, where it stands):";
const FOOT = "\nRead one with lines; act on one with line_act, only as asked.";

export function createBoard(deps: BoardDeps) {
  function rowOf(botId: string, line: Line, asker: Asker, skip: ReadonlySet<string>): BoardRow | null {
    const { thread } = asker, own = thread !== undefined && deps.ownLine(botId, thread) === line.id, main = own ? deps.mainOf(line) : null;
    const sessions = deps.sessionsOf(line, asker).filter((one) => one.endedAt === null && !(own && (one.thread === thread || one.thread === main)));
    if (!sessions.length) return null;
    const held = deps.heldNow(line);
    const states = sessions.filter((one) => held !== null || !skip.has(one.thread)).flatMap((one) => { const state = deps.stateOf(line, one.thread); return underWay(one, state) ? [state!] : []; }).sort((a, b) => b.at - a.at);
    // Its own, held, says it itself: no turn begins there.
    if (!states.length && (held === null || own)) return null;
    const blocked = states.find((state) => state.blocked !== null), told = leading(states);
    const stands = [
      ...(held === "taken" ? ["an operator answers in it"] : held === "paused" ? ["paused"] : []),
      ...(told?.status === "working" ? ["working"] : told?.status === "queued" ? ["waits its turn"] : []),
      ...(blocked?.blocked && blocked.blocked !== "paused" ? [WAITS_FOR[blocked.blocked]] : []),
    ];
    return { line, at: told?.at || Math.max(...sessions.map(({ openedAt }) => openedAt)), status: stands.join(", "), blocked: blocked !== undefined };
  }

  return {
    /** Empty with nothing under way. What a person must settle comes first, then the latest. `skip`: the conversations told
     * of beside it (demands/prompt.ts); `max`: the rows that leaves. */
    boardFor(botId: string, asker: Asker, { skip, max }: { skip: ReadonlySet<string>; max: number } = { skip: new Set(), max: BOARD_LINES }): string {
      const rows = deps.linesOf(botId).filter((line) => deps.shows(asker, line)).flatMap((line) => rowOf(botId, line, asker, skip) ?? [])
        .sort((a, b) => Number(b.blocked) - Number(a.blocked) || b.at - a.at);
      if (!rows.length) return "";
      const said = rows.map(({ line, at, status }) => `\n- ${shortId(line.id)} ${kindOf(line)}: ${status}, since ${stamp(at)}`);
      const whole = (count: number) => HEAD + said.slice(0, count).join("") + (count < said.length ? `\n${said.length - count} more: lines lists them.` : "") + FOOT;
      let count = Math.min(said.length, BOARD_LINES, max);
      while (count > 0 && Buffer.byteLength(whole(count)) > BOARD_BYTES) count--;
      return whole(count);
    },
  };
}

export type Board = ReturnType<typeof createBoard>;
