// The server's side of reading across lines of work (work-lines/access.ts, ADR 0034) and its routes.
import { layerId, memberAudience, roomAudience, subjectAudience, audienceMember, type Audience } from "../audience.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import type { BotOperators } from "../identity/bot-operators.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { RouteHandler } from "../routes/table.ts";
import { createWorkLinesRoutes } from "../routes/work-lines.ts";
import type { Message, Store } from "../store.ts";
import { loadedThreadNotes, readThreadNotes } from "../thread-notes.ts";
import { taskIn } from "../thread-lookup.ts";
import { createLineAccess, type LineAccess } from "../work-lines/access.ts";
import type { Line } from "../work-lines/lines.ts";
import type { LinePlaces } from "./line-places.ts";
import type { messagePages } from "./message-pages.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface LineAccessHostDeps {
  lines: Pick<WorkLinesHost, "registry">;
  places: LinePlaces;
  store: Pick<Store, "bot" | "botByThread" | "group">;
  operators: Pick<BotOperators, "isOperator" | "recordRead">;
  people: Pick<PeopleDirectory, "byKey">;
  audienceOf(threadId: string): Audience;
  /** What this person sees now, by their own access alone. */
  visibleFor(person: { key: string; email: string }): VisibleSet;
  sees(auth: RequestAuth, botId: string): boolean;
  pages: Pick<ReturnType<typeof messagePages>, "messagePage" | "messagePageBefore">;
  personName(key: string): string | null | undefined;
}

export function lineAudience(line: Line): Audience {
  if (line.origin === "person" && line.ref !== null) return memberAudience(line.ref);
  return line.origin === "room" && line.ref !== null ? roomAudience(line.ref) : subjectAudience(line.id);
}

export function createLineAccessHost({ lines, places, store, operators, people, audienceOf, visibleFor, sees, pages, personName }: LineAccessHostDeps): { access: LineAccess; routes: RouteHandler } {
  const access = createLineAccess({
    line: (id) => lines.registry()?.line(id) ?? null,
    ofThread: places.ofThread,
    uses(key, line) {
      const person = people.byKey(key);
      if (person?.state !== "active") return "none";
      const visible = visibleFor({ key, email: person.email });
      if (!visible.seesAudience(line.bot, lineAudience(line))) return "none";
      const level = visible.level(line.bot);
      return (line.origin === "person" || line.origin === "room") && (level === "chat" || level === "edit") ? "act" : "read";
    },
    isOperator: operators.isOperator,
    privateTo(threadId, who) {
      if (who.startsWith("person:")) return audienceMember(audienceOf(threadId)) === who.slice("person:".length);
      const opened = taskIn(store.botByThread(threadId)?.tasks, threadId)?.openedBy;
      return opened?.kind === "consult" && opened.botId === who.slice("bot:".length);
    },
    record(who, line, action) {
      if (action !== "read") throw new Error(`nothing records "${action}" yet`);
      operators.recordRead(line.bot, who, line);
    },
  });
  const routes = createWorkLinesRoutes({
    registry: lines.registry, bot: (id) => { const bot = store.bot(id); return Boolean(bot && !bot.hidden); }, sees,
    person: (auth) => { const key = auth.kind === "session" ? personKey(auth.session) : null; return key !== null && people.byKey(key)?.state === "active" ? key : null; },
    linesOf: places.linesOf, sessionsOf: places.sessionsOf,
    shows: (person, line) => access.shows({ person }, line), reachLine: access.reachLine,
    nameOf: (line) => (line.ref === null ? null : line.origin === "person" ? personName(line.ref) : line.origin === "room" ? store.group(line.ref)?.name : null) ?? null,
    notes: (line, thread) => loadedThreadNotes(readThreadNotes(layerId(line.bot, lineAudience(line)), thread)).text,
    page(thread, before, limit) {
      const page: { messages: unknown[]; hasMore?: boolean } | null = before === undefined ? pages.messagePage(thread, limit) : pages.messagePageBefore(thread, before, limit);
      return page && { messages: page.messages as Message[], ...(page.hasMore === undefined ? {} : { hasMore: page.hasMore }) };
    },
  });
  return { access, routes };
}
