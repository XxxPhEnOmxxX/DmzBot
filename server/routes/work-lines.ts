// GET /api/bots/<id>/lines → the bot's lines of work who asks may see, with where each stands (ADR 0034).
// GET /api/bots/<id>/lines/<line>?session=&before=&limit= → one line: its sessions, its notes and a page of messages.
// POST /api/bots/<id>/lines/<line>/actions {action, text?, session?} → guides, pauses, resumes, cancels, takes over or gives back.
// Security: this is the only way an operator reaches a line that is not theirs, so it answers for itself who may
// (work-lines/access.ts): a person's own session, never a script token or a turn. Whoever may not is told nothing is there.
import type { LineActed, LineDetail, LinesPage } from "../../shared/work-lines.ts";
import { z } from "zod";

import { pageSize } from "../host/message-pages.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Message } from "../store.ts";
import { userError } from "../user-errors.ts";
import type { Asker, LineAction, Reach } from "../work-lines/access.ts";
import type { LineActions } from "../work-lines/actions.ts";
import type { Line, LineSession, WorkLines } from "../work-lines/lines.ts";
import type { SessionState } from "../work-lines/session-state.ts";
import { lineMessage, lineView } from "../work-lines/view.ts";
import { PASS, type RouteHandler } from "./table.ts";

const LINES = /^\/api\/bots\/([\w-]{1,128})\/lines(?:\/([\w-]{1,128})(?:\/(actions))?)?$/;
const BODY = z.object({ action: z.enum(["guide", "pause", "resume", "cancel", "take", "return"]), text: z.string().max(20_000).optional(), session: z.string().max(128).optional() }).strict();
const REFUSED = { here: [409, "serverError.lines.badAction"], "no-words": [400, "serverError.lines.noWords"], "no-session": [409, "serverError.lines.noSession"], room: [409, "serverError.lines.room"] } as const;
const LIST_PAGE = 50, SESSIONS = 50, MESSAGES = 30;

export interface WorkLinesRouteDeps {
  /** `features.singleLine`: with it off nothing of this is there, and nothing changes for who uses the bots. */
  on(): boolean;
  registry(): WorkLines | null;
  bot(botId: string): boolean;
  sees(auth: RequestAuth, botId: string): boolean;
  /** The key of the person behind a session. */
  person(auth: RequestAuth): string | null;
  linesOf(botId: string): Line[];
  sessionsOf(line: Line): LineSession[];
  /** As of now: work that waits for its turn says so. */
  stateOf(line: Line, thread: string): SessionState | null;
  shows(person: string, line: Line): boolean;
  reachLine(who: Asker, line: string, action: LineAction): Reach;
  act: LineActions;
  holdOf(line: Line): { paused: boolean; takenBy: { person: string; at: number } | null };
  personName(key: string): string;
  nameOf(line: Line): string | null;
  notes(line: Line, thread: string): string;
  /** Null: no such message. */
  page(threadId: string, before: string | undefined, limit: number): { messages: readonly Message[]; hasMore?: boolean } | null;
}

export function createWorkLinesRoutes(deps: WorkLinesRouteDeps): RouteHandler {
  return async ({ req, res, path, url, method, auth, json, readBody }) => {
    const [, botId, lineId, actions] = LINES.exec(path) ?? [];
    if (!botId || lineId === "counts" || method !== (actions ? "POST" : "GET")) return PASS;
    const missing = () => json(res, 404, userError("serverError.bot.missing"));
    const person = auth.kind === "session" && !auth.session.token ? deps.person(auth) : null;
    if (person === null || !deps.on() || !deps.bot(botId)) return missing();
    if (!deps.registry()) return json(res, 503, userError("serverError.lines.unreadable"));
    const view = (line: Line, sessions = deps.sessionsOf(line)) => {
      const { paused, takenBy } = deps.holdOf(line);
      return lineView(line, sessions, (thread) => deps.stateOf(line, thread), deps.nameOf(line), person, { paused, taken: takenBy && { by: deps.personName(takenBy.person), mine: takenBy.person === person, at: takenBy.at } });
    };

    if (lineId === undefined) {
      const lines = deps.linesOf(botId).filter((line) => deps.shows(person, line)).map((line) => view(line)).sort((a, b) => b.since - a.since);
      if (!lines.length && !deps.sees(auth, botId)) return missing();
      const page = Math.max(0, Math.trunc(Number(url.searchParams.get("page") ?? 0)) || 0);
      return json(res, 200, { lines: lines.slice(page * LIST_PAGE, (page + 1) * LIST_PAGE), total: lines.length } satisfies LinesPage);
    }

    const limit = pageSize(url.searchParams.get("limit")) || MESSAGES;
    const line = deps.linesOf(botId).find(({ id }) => id === lineId);
    if (!line || !deps.shows(person, line)) return missing();
    if (actions) {
      const parsed = BODY.safeParse(await readBody(req));
      if (!parsed.success) return json(res, 400, userError("serverError.lines.badAction"));
      const done = await deps.act({ person }, line.id, parsed.data.action, parsed.data.text, parsed.data.session);
      if (done.ok) return json(res, 200, { changed: done.changed, line: view(line) } satisfies LineActed);
      if (done.why === "missing") return missing();
      if (done.why === "taken") return json(res, 409, userError("serverError.lines.taken", { person: deps.personName(done.by) }));
      const [status, key] = REFUSED[done.why];
      return json(res, status, userError(key));
    }
    const sessions = deps.sessionsOf(line), latest = [...sessions].reverse();
    const asked = url.searchParams.get("session"), session = asked === null ? latest[0]?.thread ?? null : latest.find(({ thread }) => thread === asked)?.thread;
    if (session === undefined || !deps.reachLine({ person }, line.id, "read").ok) return missing();
    const page = session === null ? { messages: [] } : deps.page(session, url.searchParams.get("before") ?? undefined, limit);
    if (!page) return missing();
    return json(res, 200, {
      line: view(line, sessions), notes: session === null ? "" : deps.notes(line, session), session,
      sessions: latest.slice(0, SESSIONS).map(({ thread, openedAt, endedAt, outcome }) => ({ thread, openedAt, endedAt, outcome, state: deps.stateOf(line, thread) })),
      messages: page.messages.map(lineMessage), earlier: page.hasMore ? page.messages[0]?.id ?? null : null,
    } satisfies LineDetail);
  };
}
