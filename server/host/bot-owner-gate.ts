// What a bot's owner sets up without bots.manage in server mode (2026-12-17-09): the lines of route-permissions.ts marked
// `ownerToo`. Security: the route gate lets any person reach them, so this is where everyone but the owner, read from the
// bot as it is now, is refused; and nothing of another person's conversation on a shared bot reaches the owner through them.
import type { IncomingMessage, ServerResponse } from "node:http";

import { botOwner, type OwnedBot } from "../../shared/bot-owner.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { onJsonBody, onParsedBody } from "../harness/http.ts";
import { permissionRefusal } from "../identity/trust-fields.ts";
import { findRoute } from "../identity/route-gate.ts";
import { respondsForBot } from "../bot-responsibility.ts";
import { readMemoryJournal } from "../memory-journal.ts";
import { threadNotesPath } from "../memory-store.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { userErrorFields } from "../user-errors.ts";

export interface BotOwnerGateDeps {
  bot(botId: string): OwnedBot | undefined;
  room?(groupId: string): { createdBy?: string } | undefined;
  /** Throws the refusal of new spending a reached budget or usage cap holds. */
  assertBudget?(botId: string): void;
}

type Row = { threadId?: unknown; path?: unknown };

const refuse = (status: number, error: string): never => {
  throw Object.assign(new Error(error), { status });
};
const hiddenRow = (visible: VisibleSet, row: Row): boolean => {
  // An empty id is no conversation at all (a page's connector call, connector-gate.ts).
  if (typeof row.threadId === "string" && row.threadId && visible.hides(row.threadId)) return true;
  const notes = typeof row.path === "string" ? /^memory\/threads\/([\w-]+)\.md$/.exec(row.path)?.[1] : undefined;
  return notes !== undefined && row.path === threadNotesPath(notes) && visible.hides(notes);
};

export function createBotOwnerGate(deps: BotOwnerGateDeps) {
  /** Null to let the request through, else the refusal (403). Throws the 404 of what names another person's conversation. */
  return function ownerRefusal(req: IncomingMessage, res: ServerResponse | undefined, auth: RequestAuth, method: string, path: string, visible: VisibleSet) {
    const entry = auth.kind === "session" && auth.principal ? findRoute(method, path) : null;
    if (auth.kind !== "session" || !(entry?.ownerToo || entry?.managerToo)) return null;
    const roomId = /^\/api\/groups\/([\w-]+)$/.exec(path)?.[1];
    const botId = /^\/api\/bots\/([\w-]+)(?:\/|$)/.exec(path)?.[1] ?? "";
    // Removing a skill from every bot is the company's, not one bot's.
    const everyBot = new URL(req.url ?? "/", "http://local").searchParams.get("scope") === "all-bots";
    const judge = () => {
      if (roomId) return may(auth, "server.manage") || deps.room?.(roomId)?.createdBy === personKey(auth.session) ? null : permissionRefusal("server.manage");
      if (may(auth, "bots.manage")) return null;
      const bot = deps.bot(botId);
      if (bot === undefined || everyBot) return permissionRefusal("bots.manage");
      if (entry.managerToo && respondsForBot(personKey(auth.session), botId)) return null;
      return entry.ownerToo && botOwner(bot) === personKey(auth.session) ? null : permissionRefusal("bots.manage");
    };
    const refused = judge();
    if (refused) return refused;
    // Asked again once the body is here, of the profile and the owner as they are then (2026-12-17-26).
    if (method.toUpperCase() !== "GET" && method.toUpperCase() !== "HEAD") onParsedBody(req, () => {
      const late = judge();
      if (late) throw Object.assign(new Error(late.error), { status: 403 }, userErrorFields(late));
      return null;
    });
    if (roomId || may(auth, "bots.manage")) return null;
    const named = /\/prepared-tasks\/([\w-]+)$/.exec(path)?.[1];
    if (named && visible.hides(named)) refuse(404, "no such conversation");
    const revert = /\/memory\/journal\/([\w-]+)\/revert$/.exec(path)?.[1];
    if (revert && readMemoryJournal(botId, Number.MAX_SAFE_INTEGER).some((row) => row.id === revert && hiddenRow(visible, row))) {
      refuse(404, "no such memory change");
    }
    if (path.endsWith("/avatar/generate")) deps.assertBudget?.(botId);
    if (res && /\/(?:activity|memory\/journal)$/.test(path)) {
      onJsonBody(res, (body) => {
        const record = body as { rows?: Row[]; entries?: Row[] };
        const narrow = (rows: Row[]) => rows.filter((row) => !hiddenRow(visible, row));
        return { ...record, ...(record.rows ? { rows: narrow(record.rows) } : {}), ...(record.entries ? { entries: narrow(record.entries) } : {}) };
      });
    }
    return null;
  };
}
