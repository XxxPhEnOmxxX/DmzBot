// The lines and line_act tools: GET /api/internal/lines?action=list|read&line=&session=&page= and POST /api/internal/line-act.
// Security invariants: who asks is what the server knows of the turn, never what the call says; whoever may not reach a
// line is told what is told of one that is not there; what comes of a line is given as data; and the turn is marked
// before it is given anything of a line that is not its own (ADR 0034).
import { z } from "zod";

import { defuse, recordsText } from "../records-block.ts";
import type { Message } from "../store.ts";
import type { Asker, LineAction, Reach } from "../work-lines/access.ts";
import type { ActResult, LineActions } from "../work-lines/actions.ts";
import { kindOf, leading, named, shortId, stamp } from "../work-lines/board.ts";
import type { Line, LineSession } from "../work-lines/lines.ts";
import type { SessionState } from "../work-lines/session-state.ts";
import { lineMessage } from "../work-lines/view.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const LINES_PATH = "/api/internal/lines", ACT_PATH = "/api/internal/line-act";
const LIST_MAX = 100, SESSIONS_MAX = 10, MESSAGES = 30, PAGES_MAX = 100, MESSAGE_MAX = 2_000;
const ID = z.string().trim().min(1).max(128);
const READ = z.object({ action: z.enum(["list", "read"]).default("list"), line: ID.optional(), session: ID.optional(), page: z.coerce.number().int().min(1).max(PAGES_MAX).default(1) });
const ACT = z.strictObject({ action: z.enum(["guide", "pause", "resume", "cancel"]), line: ID, text: z.string().max(20_000).optional(), session: ID.optional() });

const MISSING = "There is no such line here for who asks. lines with action list says which there are.";
const REFUSED: Record<Exclude<Extract<ActResult, { ok: false }>["why"], "missing" | "taken">, string> = {
  "no-words": "Nothing was said: guide needs text, with what to tell it.",
  "no-session": "Nobody was told: no other session of that line is open for it. lines with action read says which sessions there are.",
  room: "Not done: in a room, say it in the room itself.",
  here: "Not done: pausing the line of this conversation would leave nobody here able to resume it. The person can pause it on the web.",
};
const DONE = { guide: "Told. Its answer stays in that line; read it there later.", pause: "Paused: no turn starts there until it is resumed.", resume: "Resumed: what waited goes on.", cancel: "Cancelled: its work was stopped." };

export interface InternalLinesDeps {
  /** `features.singleLine`. */
  on(): boolean;
  readable(): boolean;
  /** Who the turn is for, as the server knows it. */
  askerOf(turn: { botId: string; threadId: string; generation: string }): Asker;
  linesOf(botId: string): Line[];
  /** The ones they may read. */
  sessionsOf(line: Line, who: Asker): LineSession[];
  stateOf(line: Line, thread: string): SessionState | null;
  shows(who: Asker, line: Line): boolean;
  allows(who: Asker, line: string, action: LineAction): "own" | "item" | "operator" | "owner" | null;
  reachLine(who: Asker, line: string, action: LineAction): Reach;
  heldNow(line: Line): "paused" | "taken" | null;
  nameOf(line: Line): string | null;
  act: LineActions;
  personName(key: string): string;
  notes(line: Line, thread: string, who: Asker): string;
  page(threadId: string, before: string | undefined, limit: number): { messages: readonly Message[]; hasMore?: boolean } | null;
  /** The turn of this conversation is given what is of another line. */
  readAcross(threadId: string): void;
  /** What one conversation read of outside comes with what is taken from it. */
  inherit(from: string, to: string): void;
}
export interface LinesTurn { botId: string; threadId: string; generation: string; active(): boolean; readBody(): Promise<unknown> }

const standing = (state: SessionState | null): string => (state ? `${state.status}${state.blocked ? `, blocked: ${state.blocked}` : ""}` : "no turn yet");

function told(message: Message): string {
  const { at, role, kind, text, by, operator, tool, card, files } = lineMessage(message);
  const what = tool ? `tool ${tool.name}: ${tool.ok === undefined ? "no result" : tool.ok ? "ok" : "failed"}` : `${operator ? "operator" : role}${by ? ` (${by})` : ""}: ${text ?? (card ? "" : kind)}`;
  const whole = `${what}${card ? ` [card: ${card.title}${card.answered ? `, answered ${card.answered}` : ""}]` : ""}${files ? ` [files: ${files.join(", ")}]` : ""}`;
  return `${stamp(at)} ${whole.length > MESSAGE_MAX ? `${whole.slice(0, MESSAGE_MAX)}…` : whole}`;
}

export function createInternalLinesRoutes(deps: InternalLinesDeps) {
  const row = (line: Line, who: Asker): string => {
    const open = deps.sessionsOf(line, who).filter(({ endedAt }) => endedAt === null), states = open.flatMap(({ thread }) => deps.stateOf(line, thread) ?? []).sort((a, b) => b.at - a.at);
    const now = leading(states) ?? null, held = deps.heldNow(line), name = deps.nameOf(line);
    return `${shortId(line.id)} ${kindOf(line)}${name ? ` (${name})` : ""}: ${open.length ? standing(now) : "no open session"}${held ? `, ${held === "taken" ? "an operator answers in it" : "paused"}` : ""}, ${open.length} open, since ${stamp(now?.at || line.createdAt)}`;
  };

  /** Where the work is: of the open sessions, the one that says how the line stands; else the latest. */
  function toRead(line: Line, latest: readonly LineSession[]): LineSession | undefined {
    const states = latest.flatMap((session) => { const state = session.endedAt === null ? deps.stateOf(line, session.thread) : null; return state ? [{ session, state }] : []; });
    const lead = leading(states.map(({ state }) => state).filter(({ status, blocked }) => status === "working" || status === "queued" || blocked !== null));
    return states.find(({ state }) => state === lead)?.session ?? latest[0];
  }

  /** The nth page back from the latest; null past the first message. */
  function pageOf(thread: string, page: number): { messages: readonly Message[]; more: boolean } | null {
    let before: string | undefined;
    for (let at = 1; ; at++) {
      const found = deps.page(thread, before, MESSAGES);
      if (!found) return null;
      const more = found.hasMore === true && found.messages.length > 0;
      if (at === page) return { messages: found.messages, more };
      if (!more) return null;
      before = found.messages[0]!.id;
    }
  }

  return (turn: LinesTurn): RouteHandler => async ({ res, path, url, method, json }) => {
    if (path !== LINES_PATH && path !== ACT_PATH) return PASS;
    if (!deps.on()) return json(res, 404, { error: MISSING });
    if (method !== (path === ACT_PATH ? "POST" : "GET")) return json(res, 405, { error: "method not allowed" });
    if (!deps.readable()) return json(res, 503, { error: "Your lines of work cannot be read now. Say so; don't guess what goes on in them." });
    const sent = path === ACT_PATH ? await turn.readBody() : null;
    // After the body, which may take a while to come.
    if (!turn.active()) return json(res, 401, { error: "This turn is over." });
    const who = deps.askerOf(turn), seen = deps.linesOf(turn.botId).filter((line) => deps.shows(who, line));
    const find = (asked: string) => named(seen, ({ id }) => id, asked);

    if (path === ACT_PATH) {
      const parsed = ACT.safeParse(sent);
      if (!parsed.success) return json(res, 400, { error: "line_act takes action (guide, pause, resume or cancel), line, and for guide text and maybe session. Taking a line over is done by a person, on the web." });
      const { action, text } = parsed.data, line = find(parsed.data.line);
      if (!line) return json(res, 404, { error: MISSING });
      const asked = parsed.data.session, session = asked === undefined ? undefined : named(deps.sessionsOf(line, who), ({ thread }) => thread, asked)?.thread;
      if (asked !== undefined && session === undefined) return json(res, 409, { error: REFUSED["no-session"] });
      const done = await deps.act(who, line.id, action, text, session);
      if (done.ok) return json(res, 200, { text: done.changed ? DONE[action] : "Nothing changed: it already stood so." });
      if (done.why === "missing") return json(res, 404, { error: MISSING });
      return json(res, 409, { error: done.why === "taken" ? "Not done: an operator answers in that line now." : REFUSED[done.why] });
    }

    const parsed = READ.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return json(res, 400, { error: "lines takes action list, or read with line and maybe session and page." });
    const { action, page } = parsed.data;
    if (action === "list") {
      const rows = seen.map((line) => row(line, who));
      return json(res, 200, { text: rows.length ? recordsText("your lines of work", [...rows.slice(0, LIST_MAX), ...(rows.length > LIST_MAX ? [`${rows.length - LIST_MAX} more are not listed`] : [])].join("\n")) : "There is no line of work to show." });
    }
    const line = parsed.data.line === undefined ? null : find(parsed.data.line);
    if (!line) return json(res, 404, { error: MISSING });
    const latest = [...deps.sessionsOf(line, who)].reverse(), asked = parsed.data.session;
    const session = asked === undefined ? toRead(line, latest.filter(({ thread }) => thread !== turn.threadId)) ?? latest[0] : named(latest, ({ thread }) => thread, asked);
    if (asked !== undefined && !session) return json(res, 404, { error: "That line has no such session. Read it without session to see which it has." });
    const as = deps.allows(who, line.id, "read");
    if (!deps.reachLine(who, line.id, "read").ok) return json(res, 404, { error: MISSING });
    if (as !== "own") deps.readAcross(turn.threadId);
    if (session && session.thread !== turn.threadId) deps.inherit(session.thread, turn.threadId);

    const found = session ? pageOf(session.thread, page) : { messages: [], more: false };
    if (!found) return json(res, 200, { text: "There are no more messages: that page is before the first one." });
    const state = session ? deps.stateOf(line, session.thread) : null, notes = session && page === 1 ? deps.notes(line, session.thread, who).trim() : "";
    const words = [
      row(line, who),
      ...(page === 1 ? [
        ...latest.slice(0, SESSIONS_MAX).map((one) => `Session ${shortId(one.thread)}${one === session ? " (read here)" : ""}: ${one.endedAt === null ? standing(deps.stateOf(line, one.thread)) : `ended ${stamp(one.endedAt)}, ${one.outcome}`}`),
        ...(state?.goal ? [`Goal: ${state.goal}`] : []), ...(state?.done.length ? [`Done: ${state.done.join("; ")}`] : []), ...(state?.pending.length ? [`Open: ${state.pending.join("; ")}`] : []),
        ...(state?.stale && (state.goal || state.done.length || state.pending.length) ? ["These words miss what happened since."] : []), ...(notes ? ["Notes:", notes] : []),
      ] : []),
      "Messages:", ...(found.messages.length ? found.messages.map((message) => defuse(told(message))) : ["none"]),
    ].join("\n");
    return json(res, 200, { text: `${recordsText("another conversation of yours", words)}${found.more ? `\nPage ${page + 1} has earlier messages.` : ""}` });
  };
}

export type InternalLinesRoutes = ReturnType<typeof createInternalLinesRoutes>;
