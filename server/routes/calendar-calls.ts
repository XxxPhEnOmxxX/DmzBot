import type { CalendarCall, CalendarCallInput, CalendarCallManager, CalendarCallPatch } from "../calendar-calls.ts";
import type { CallReaders } from "../host/call-readers.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { GroupRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface CalendarCallRouteDeps {
  calls: Pick<CalendarCallManager, "list" | "get" | "create" | "update" | "remove">;
  /** Who may have a call, by the bots in it (host/call-readers.ts). */
  readers: Pick<CallReaders, "reads" | "seesRoom" | "author">;
  /** The audience refusal for a roster, worded once in index.ts and shared with room creation. */
  audienceConflict(body: unknown): string | null;
  /** The room a multi-bot call opens. index.ts also uses it when a call is delivered. */
  ensureRoom(call: CalendarCall): GroupRecord;
  /** The room as this caller may see it. */
  roomView(auth: RequestAuth, group: GroupRecord): object;
  messages(threadId: string): unknown[];
}

const MISSING = { error: "no such scheduled call" };
/** The ids as the manager will read them (calendar-calls.ts), so none passes here in another form. */
const namedBots = (body: unknown): string[] => {
  const ids = body && typeof body === "object" ? (body as { botIds?: unknown }).botIds : undefined;
  return Array.isArray(ids) ? ids.map((id) => String(id ?? "").trim()).filter(Boolean) : [];
};
/** The call as a client has it: who answers for it stays here. */
const shown = ({ createdBy: _author, ...call }: CalendarCall) => call;
/** Security: the call for who does not read all its bots. When it is, and the id that deletes it; nothing else of it. */
const timeOnly = ({ id, schedule }: CalendarCall) => ({ id, schedule });

export function createCalendarCallRoutes(deps: CalendarCallRouteDeps): RouteHandler {
  const { readers } = deps;
  return async ({ req, res, path, method, auth, json, readBody }) => {
    /** Security: a call with a bot the person does not read is answered as one that does not exist, but to list or delete it. */
    const held = (id: string): CalendarCall | null => {
      const call = deps.calls.get(id);
      return call && readers.reads(auth, call.botIds) ? call : null;
    };
    if (path === "/api/calendar-calls" && method === "GET") {
      return json(res, 200, { calls: deps.calls.list().map((call) => (readers.reads(auth, call.botIds) ? shown(call) : timeOnly(call))) });
    }
    if (path === "/api/calendar-calls" && method === "POST") {
      try {
        const body = await readBody(req);
        if (!readers.reads(auth, namedBots(body))) return json(res, 404, { error: "no such bot" });
        const conflict = deps.audienceConflict(body);
        if (conflict) return json(res, 400, { error: conflict });
        return json(res, 201, { call: shown(deps.calls.create(body as CalendarCallInput, readers.author(auth))) });
      } catch (error) {
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), { status: 400 });
      }
    }
    const calendarCallRoomMatch = path.match(/^\/api\/calendar-calls\/([\w-]+)\/room$/);
    if (calendarCallRoomMatch && method === "POST") {
      const call = held(calendarCallRoomMatch[1]!);
      if (!call) return json(res, 404, MISSING);
      if (call.botIds.length < 2) {
        return json(res, 400, { error: "single-bot events open that bot's chat directly" });
      }
      const group = deps.ensureRoom(call);
      if (!readers.seesRoom(auth, group.id)) return json(res, 404, MISSING);
      return json(res, 200, { group: { ...deps.roomView(auth, group), messages: deps.messages(group.threadId) } });
    }
    const calendarCallMatch = path.match(/^\/api\/calendar-calls\/([\w-]+)$/);
    if (calendarCallMatch && method === "PATCH") {
      if (!held(calendarCallMatch[1]!)) return json(res, 404, MISSING);
      try {
        const body = await readBody(req);
        if (!held(calendarCallMatch[1]!)) return json(res, 404, MISSING);
        if (!readers.reads(auth, namedBots(body))) return json(res, 404, { error: "no such bot" });
        const conflict = deps.audienceConflict(body);
        if (conflict) return json(res, 400, { error: conflict });
        return json(res, 200, { call: shown(deps.calls.update(calendarCallMatch[1]!, body as CalendarCallPatch, readers.author(auth))) });
      } catch (error) {
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), { status: 400 });
      }
    }
    if (calendarCallMatch && method === "DELETE") {
      return deps.calls.remove(calendarCallMatch[1]!)
        ? json(res, 200, { ok: true })
        : json(res, 404, MISSING);
    }
    return PASS;
  };
}
