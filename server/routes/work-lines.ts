// GET /api/bots/<id>/lines → the bot's lines of work who asks may see, with where each stands (ADR 0034).
// GET /api/bots/<id>/lines/counts?since=&before=&limit= → what happened in the bot's lines, and counts of it: for its operators, and
// with no name of anyone for who manages the bot or answers for its group.
// GET /api/bots/<id>/lines/<line>?session=&before=&limit= → one line: its sessions, its notes and a page of messages.
// POST /api/bots/<id>/lines/<line>/actions {action, text?, session?} → guides, pauses, resumes, cancels, takes over or gives back.
// POST /api/bots/<id>/lines/<line>/reply {text, sendId} → what whoever took it over writes to who it is with (host/line-reply.ts).
// POST /api/bots/<id>/lines/<line>/transfer {to, summary?} → another bot of the channel answers who writes there (host/messenger-transfer.ts).
// Security: this is the only way an operator reaches a line that is not theirs, so it answers for itself who may
// (work-lines/access.ts): a person's own session, never a script token or a turn. Whoever may not is told nothing is there.
import type { LineActed, LineDetail, LineOperationView, LineOut, LineReplySent, LinesPage, LineView } from "../../shared/work-lines.ts";
import type { OperatorKey } from "../../shared/bot-operators.ts";
import { z } from "zod";

import { boundRetentionDays } from "../decision-log.ts";
import type { LineReply } from "../host/line-reply.ts";
import { pageSize } from "../host/message-pages.ts";
import { lineWords } from "../host/messenger-contact.ts";
import type { Transferred } from "../host/messenger-transfer.ts";
import type { RequestAuth } from "../request-auth.ts";
import { sendIdSchema } from "../send-idempotency.ts";
import type { Message } from "../store.ts";
import { userError } from "../user-errors.ts";
import type { Asker, LineAction, Reach } from "../work-lines/access.ts";
import type { LineOperation } from "../work-lines/operation.ts";
import type { LineActions } from "../work-lines/actions.ts";
import type { Line, LineSession, WorkLines } from "../work-lines/lines.ts";
import type { SessionState } from "../work-lines/session-state.ts";
import { lineMessage, lineView } from "../work-lines/view.ts";
import { PASS, type RouteHandler } from "./table.ts";

const LINES = /^\/api\/bots\/([\w-]{1,128})\/lines(?:\/(counts|[\w-]{1,128})(?:\/(actions|transfer|reply))?)?$/;
const BODY = z.object({ action: z.enum(["guide", "pause", "resume", "cancel", "take", "return"]), text: z.string().max(20_000).optional(), session: z.string().max(128).optional() }).strict();
const TRANSFER = z.object({ to: z.string().min(1).max(200), summary: z.boolean().optional() }).strict();
const REPLY = z.object({ text: z.string().max(20_000), sendId: sendIdSchema }).strict();
const NOT_SAID = { "not-taken": "serverError.lines.notTaken", "no-session": "serverError.lines.ended", conflict: "serverError.send.idReused", asked: "serverError.lines.askedForNoMore", blocked: "serverError.lines.blockedByAdmin", "not-allowed": "serverError.lines.startNotAllowed", limit: "serverError.lines.startLimit" } as const;
const NOT_PASSED = { "no-bot": "serverError.messengers.transferNoBot", "not-here": "serverError.messengers.transferNotHere", "not-owner": "serverError.messengers.transferNotOwner", "back-and-forth": "serverError.messengers.transferNotOwner" } as const;
const REFUSED = { here: [409, "serverError.lines.badAction"], "no-words": [400, "serverError.lines.noWords"], "no-session": [409, "serverError.lines.noSession"], room: [409, "serverError.lines.room"] } as const;
const DAY_MS = 24 * 60 * 60_000, WINDOW_MS = 30 * DAY_MS, EVENTS_MAX = 200;
const WINDOW = z.object({ since: z.coerce.number().int().min(0).max(8.64e15).optional(), before: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(EVENTS_MAX).default(50) });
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
  /** The ones this person may read. */
  sessionsOf(line: Line, person: string): LineSession[];
  /** As of now: work that waits for its turn says so. */
  stateOf(line: Line, thread: string): SessionState | null;
  shows(person: string, line: Line): boolean;
  reachLine(who: Asker, line: string, action: LineAction): Reach;
  act: LineActions;
  /** What `act` would take from them now, with nothing recorded. */
  can(who: Asker, line: string): LineDetail["can"];
  /** Whether they may pass on who writes in this line: whoever could take it over. */
  mayTransfer(person: string, line: Line): boolean;
  transfer?(person: string, line: Line, to: string, summary?: boolean): Transferred;
  reply?: LineReply;
  /** What became of what an operator wrote to who the line is with; null for anything else. */
  outOf?(threadId: string, message: Message): LineOut | null;
  /** How many messages of this conversation did not leave. */
  failedOuts?(threadId: string): number;
  holdOf(line: Line): { paused: boolean; takenBy: { person: string; at: number } | null };
  handedOn(person: string, line: Line, sessions: readonly LineSession[]): LineView["handedOn"];
  personName(key: string): string;
  nameOf(line: Line): string | null;
  notes(line: Line, thread: string, person: string): string;
  operation: Pick<LineOperation, "countsOf" | "eventsOf">;
  /** Whether this person operates the bot, on the web. */
  operates(person: string, botId: string): boolean;
  /** Whether who asks manages the bot or answers for its group. */
  manages(auth: RequestAuth, botId: string): boolean;
  nameOfActor(who: OperatorKey): string | null;
  /** Null: no such message. */
  page(threadId: string, before: string | undefined, limit: number): { messages: readonly Message[]; hasMore?: boolean } | null;
}

export function createWorkLinesRoutes(deps: WorkLinesRouteDeps): RouteHandler {
  return async ({ req, res, path, url, method, auth, json, readBody }) => {
    const [, botId, lineId, actions] = LINES.exec(path) ?? [];
    if (!botId || method !== (actions ? "POST" : "GET")) return PASS;
    const missing = () => json(res, 404, userError("serverError.bot.missing"));
    const person = auth.kind === "session" && !auth.session.token ? deps.person(auth) : null;
    if (person === null || !deps.on() || !deps.bot(botId)) return missing();
    if (!deps.registry()) return json(res, 503, userError("serverError.lines.unreadable"));
    if (lineId === "counts") {
      const operator = deps.operates(person, botId);
      if (actions || !(operator || deps.manages(auth, botId))) return missing();
      const asked = WINDOW.safeParse(Object.fromEntries(url.searchParams));
      if (!asked.success) return json(res, 400, userError("serverError.lines.badWindow"));
      const { before = Infinity, limit } = asked.data;
      // No further back than what happened is kept, or the cost would be of more work than the counts.
      const since = Math.max(asked.data.since ?? Date.now() - WINDOW_MS, Date.now() - boundRetentionDays() * DAY_MS);
      const known = new Map(operator ? deps.linesOf(botId).map((line) => [line.id, deps.nameOf(line)]) : []);
      const all = deps.operation.eventsOf(botId, since).filter(({ id }) => id < before), page = all.slice(0, limit);
      const events = page.map(({ by, ...event }) => ({ ...event, name: known.get(event.line) ?? null, by: by && { kind: by.startsWith("bot:") ? "bot" as const : "person" as const, name: operator ? deps.nameOfActor(by) : null } }));
      return json(res, 200, { counts: deps.operation.countsOf(botId, since), events, earlier: all.length > limit ? page.at(-1)!.id : null } satisfies LineOperationView);
    }
    const view = (line: Line, sessions = deps.sessionsOf(line, person)) => {
      const { paused, takenBy } = deps.holdOf(line);
      const read = lineView(line, sessions, (thread) => deps.stateOf(line, thread), deps.nameOf(line), person, { paused, taken: takenBy && { by: deps.personName(takenBy.person), mine: takenBy.person === person, at: takenBy.at } }, deps.handedOn(person, line, sessions));
      // A number alone, so that the pane knows when to read the conversation again: that reading is written down.
      const failed = deps.operates(person, botId) ? sessions.reduce((sum, { thread }) => sum + (deps.failedOuts?.(thread) ?? 0), 0) : 0;
      return failed ? { ...read, failedOuts: failed } : read;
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
    if (actions === "transfer") {
      if (!deps.transfer || !deps.mayTransfer(person, line)) return missing();
      const parsed = TRANSFER.safeParse(await readBody(req));
      if (!parsed.success) return json(res, 400, userError("serverError.lines.badAction"));
      const done = deps.transfer(person, line, parsed.data.to, parsed.data.summary);
      if (done.ok) return json(res, 200, { to: "to" in done ? done.to : "" });
      return json(res, 409, done.why === "taken" ? userError("serverError.lines.taken", { person: deps.personName(done.by) }) : userError(NOT_PASSED[done.why]));
    }
    const told = (thread: string, message: Message) => lineMessage(message, deps.operates(person, botId) ? deps.outOf?.(thread, message) : null);
    if (actions === "reply") {
      if (!deps.reply || !deps.operates(person, botId)) return missing();
      const parsed = REPLY.safeParse(await readBody(req));
      if (!parsed.success) return json(res, 400, userError("serverError.lines.badAction"));
      if (!parsed.data.text.trim()) return json(res, 400, userError("serverError.lines.noReply"));
      const said = deps.reply(person, line.id, parsed.data.text, parsed.data.sendId);
      if (said.ok) return json(res, 200, { repeated: said.repeated, session: said.thread, message: told(said.thread, said.message) } satisfies LineReplySent);
      if (said.why === "missing") return missing();
      return json(res, 409, said.why === "taken" ? userError("serverError.lines.taken", { person: deps.personName(said.by) }) : userError(NOT_SAID[said.why]));
    }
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
    const sessions = deps.sessionsOf(line, person), latest = [...sessions].reverse();
    const asked = url.searchParams.get("session"), session = asked === null ? latest[0]?.thread ?? null : latest.find(({ thread }) => thread === asked)?.thread;
    if (session === undefined || !deps.reachLine({ person }, line.id, "read").ok) return missing();
    const page = session === null ? { messages: [] } : deps.page(session, url.searchParams.get("before") ?? undefined, limit);
    if (!page) return missing();
    return json(res, 200, {
      line: view(line, sessions), notes: session === null ? "" : deps.notes(line, session, person), session,
      sessions: latest.slice(0, SESSIONS).map(({ thread, openedAt, endedAt, outcome }) => ({ thread, openedAt, endedAt, outcome, state: deps.stateOf(line, thread) })),
      // What a contact wrote, and what came of work handed on, are kept as the bot reads them; a person reads the words alone.
      messages: page.messages.flatMap((message) => {
        if (line.origin !== "contact" || message.role !== "user" || message.operator || !message.text) return [told(session ?? "", message)];
        const words = lineWords(message.text);
        return words ? [{ ...told(session ?? "", { ...message, text: words.text }), ...(words.work ? { work: words.work } : {}) }] : [];
      }), can: deps.can({ person }, line.id), earlier: page.hasMore ? page.messages[0]?.id ?? null : null,
    } satisfies LineDetail);
  };
}
