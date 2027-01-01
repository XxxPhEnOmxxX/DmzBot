// The server's side of reading across lines of work (work-lines/access.ts, ADR 0034) and its routes.
import { personOperator } from "../../shared/bot-operators.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { LineView } from "../../shared/work-lines.ts";
import { layerId, memberAudience, roomAudience, subjectAudience, audienceMember, type Audience } from "../audience.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import type { BotOperators } from "../identity/bot-operators.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { RouteHandler } from "../routes/table.ts";
import { createWorkLinesRoutes, type WorkLinesRouteDeps } from "../routes/work-lines.ts";
import type { Message, Store } from "../store.ts";
import { loadedThreadNotes, readThreadNotes } from "../thread-notes.ts";
import { taskIn } from "../thread-lookup.ts";
import type { UsageRow } from "../usage-ledger.ts";
import { type Asker, createLineAccess } from "../work-lines/access.ts";
import type { Line, LineSession } from "../work-lines/lines.ts";
import { createLineOperation } from "../work-lines/operation.ts";
import type { SessionState } from "../work-lines/session-state.ts";
import { mayManageBot } from "./bot-manages.ts";
import { createLineActionsHost, openSessionsOf, type LineActionsHostDeps } from "./line-actions-host.ts";
import { createLineReply, type LineReplyDeps } from "./line-reply.ts";
import { isGroupLine } from "./messenger-group.ts";
import type { LinePlaces } from "./line-places.ts";
import type { messagePages } from "./message-pages.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface LineAccessHostDeps {
  /** `features.singleLine`. Off, no line is reached, by a route or by a tool. */
  on(): boolean;
  lines: Pick<WorkLinesHost, "registry">;
  places: LinePlaces;
  store: Pick<Store, "bot" | "botByThread" | "group">;
  operators: Pick<BotOperators, "isOperator" | "recordUse">;
  people: Pick<PeopleDirectory, "byKey">;
  audienceOf(threadId: string): Audience;
  /** What this person sees now, by their own access alone. */
  visibleFor(person: { key: string; email: string }): VisibleSet;
  sees(auth: RequestAuth, botId: string): boolean;
  /** Where a session stands as of now (work-lines/board.ts `stateNow`). */
  stateOf(line: Line, thread: string): SessionState | null;
  pages: Pick<ReturnType<typeof messagePages>, "messagePage" | "messagePageBefore">;
  personName(key: string): string | null | undefined;
  /** The usage ledger's rows from then on. */
  usage(from: number): UsageRow[];
  actions: Omit<LineActionsHostDeps, "lines" | "places" | "access" | "personName">;
  /** Who writes in this line by a messenger goes on with another bot (host/messenger-transfer.ts). */
  transfer?: WorkLinesRouteDeps["transfer"];
  /** What becomes of what an operator writes to who the line is with (host/messenger-operator.ts). */
  messengers?: { outOf: NonNullable<WorkLinesRouteDeps["outOf"]>; failedOuts?: WorkLinesRouteDeps["failedOuts"];
    /** Whether this person answers for what that line holds of a channel that fell, and still may (2026-12-27-99). */
    readsDown?(line: Line, person: string): boolean } & Pick<LineReplyDeps, "isOut" | "barred" | "begin">;
}

export function lineAudience(line: Line): Audience {
  if (line.origin === "person" && line.ref !== null) return memberAudience(line.ref);
  return line.origin === "room" && line.ref !== null ? roomAudience(line.ref) : subjectAudience(line.id);
}

export function createLineAccessHost({ on, lines, places, store, operators, people, audienceOf, visibleFor, sees, stateOf, pages, personName, usage, actions, transfer, messengers }: LineAccessHostDeps) {
  const access = createLineAccess({
    line: (id) => (on() ? lines.registry()?.line(id) ?? null : null),
    ofThread: places.ofThread,
    uses(key, line) {
      const person = people.byKey(key);
      if (person?.state !== "active") return "none";
      const visible = visibleFor({ key, email: person.email });
      if (!visible.seesAudience(line.bot, lineAudience(line), false)) return "none";
      const level = visible.level(line.bot);
      return (line.origin === "person" || line.origin === "room") && (level === "chat" || level === "edit") ? "act" : "read";
    },
    // Of who writes there none has an account here: a line of another person is of another origin (ADR 0034, as amended).
    owns(key, line) {
      const bot = store.bot(line.bot);
      if ((line.origin === "contact" || isGroupLine(line)) && bot != null && defaultBotPerson(bot) === key) return people.byKey(key)?.state === "active";
      return messengers?.readsDown?.(line, key) === true;
    },
    isOperator: operators.isOperator,
    privateTo(threadId, who) {
      if (who.startsWith("person:")) return audienceMember(audienceOf(threadId)) === who.slice("person:".length);
      const opened = taskIn(store.botByThread(threadId)?.tasks, threadId)?.openedBy;
      return opened?.kind === "link" && opened.botId === who.slice("bot:".length);
    },
    roots: (id) => lines.registry()?.sessionsOf(id).map(({ rootLine }) => rootLine) ?? [],
    record: (who, line, action) => { operators.recordUse(line.bot, who, line, action); },
  });
  const act = createLineActionsHost({ ...actions, lines, places, access, personName });
  const { outside } = actions;
  const reply = outside && messengers && createLineReply({
    line: (id) => lines.registry()?.line(id) ?? null, sessions: (line) => places.sessionsOf(line).map(({ thread }) => thread), open: (line) => openSessionsOf({ ...actions, places }, line),
    access, takenBy: actions.held.holds.takenBy, store: actions.store, personName, outside, isOut: messengers.isOut, barred: messengers.barred, ...(messengers.begin ? { begin: messengers.begin } : {}),
    wrote(botId, threadId) { const bot = store.bot(botId); if (bot) actions.wrote(bot, threadId); },
    acted(line, person, thread) {
      try { lines.registry()?.recordLine({ line: line.id, kind: "guided", actor: personOperator(person), thread }); }
      catch (error) { console.error(`work lines: what was done to one was not kept (${error instanceof Error ? error.name : "error"})`); }
    },
  });
  const nameOf = (line: Line): string | null => (line.ref === null ? null : line.origin === "person" ? personName(line.ref) : line.origin === "room" ? store.group(line.ref)?.name : null) ?? null;
  /** `who` left out: for the server itself. */
  const sessionsOf = (line: Line, who?: Asker): LineSession[] => places.sessionsOf(line).filter((session) => who === undefined || access.opens(who, line, session));
  // One text for the whole line, so it is for who may read all that went into it.
  const notes = (line: Line, thread: string, who: Asker): string => !places.sessionsOf(line).every((session) => access.opens(who, line, session)) ? "" : loadedThreadNotes(readThreadNotes(layerId(line.bot, lineAudience(line)), thread)).text;
  function page(thread: string, before: string | undefined, limit: number): { messages: Message[]; hasMore?: boolean } | null {
    const found: { messages: unknown[]; hasMore?: boolean } | null = before === undefined ? pages.messagePage(thread, limit) : pages.messagePageBefore(thread, before, limit);
    return found && { messages: found.messages as Message[], ...(found.hasMore === undefined ? {} : { hasMore: found.hasMore }) };
  }
  function handedOn(key: string, sessions: readonly LineSession[]): LineView["handedOn"] {
    const work = sessions.filter(({ endedAt }) => endedAt === null).flatMap(({ thread }) => actions.handedOn(thread)), person = work.length ? people.byKey(key) : null;
    if (!person) return [];
    const visible = visibleFor({ key, email: person.email });
    return work.map(({ botId, groupId }) => ({ bot: (visible.bot(botId) && store.bot(botId)?.name) || null, room: (groupId !== undefined && visible.group(groupId) && store.group(groupId)?.name) || null }));
  }
  const operation = createLineOperation({ registry: lines.registry, linesOf: places.linesOf, sessionsOf: places.sessionsOf, usage });
  const operates = (person: string, botId: string): boolean => access.operates({ person }, botId);
  // Someone's own DmzBot is nobody else's to look at, whoever manages the bots.
  const manages = (auth: RequestAuth, botId: string): boolean => { const bot = store.bot(botId), own = bot && defaultBotPerson(bot); return own ? auth.kind === "session" && personKey(auth.session) === own : mayManageBot(auth, botId); };
  const person = (auth: RequestAuth): string | null => { const key = auth.kind === "session" ? personKey(auth.session) : null; return key !== null && people.byKey(key)?.state === "active" ? key : null; };
  const listed = (id: string): boolean => { const bot = store.bot(id); return Boolean(bot && !bot.hidden); };
  const routes: RouteHandler = createWorkLinesRoutes({
    on, stateOf, nameOf, notes: (line, thread, person) => notes(line, thread, { person }), page, operation,
    operates, manages, person,
    nameOfActor(who) {
      const key = who.slice(who.indexOf(":") + 1);
      return (who.startsWith("bot:") ? store.bot(key)?.name : personName(key) ?? people.byKey(key)?.name) || null;
    },
    ...(transfer ? { transfer } : {}), ...(reply ? { reply } : {}), ...(messengers ? { outOf: messengers.outOf, failedOuts: messengers.failedOuts } : {}), mayTransfer: (person, line) => access.allows({ person }, line.id, "take") === "operator",
    act, can: act.can, holdOf: ({ id }) => ({ paused: actions.held.holds.paused(id), takenBy: actions.held.holds.takenBy(id) }), personName: (key) => personName(key) ?? "",
    registry: lines.registry, bot: listed, sees,
    linesOf: places.linesOf, sessionsOf: (line, person) => sessionsOf(line, { person }), handedOn: (person, _line, sessions) => handedOn(person, sessions),
    shows: (person, line) => access.shows({ person }, line), reachLine: access.reachLine,
  });
  /** Whom the counts of a bot's work are for: its operators, and who manages it. */
  const seesCounts = (auth: RequestAuth, botId: string): boolean => { const key = person(auth); return key !== null && listed(botId) && (operates(key, botId) || manages(auth, botId)); };
  return { access, act, routes, sessionsOf, nameOf, notes, page, counted: { sees: seesCounts, usage } };
}
