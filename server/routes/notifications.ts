import { userError } from "../user-errors.ts";
import { clearNotificationLog, markNotificationLogRead, NOTIFICATION_LOG_LIMIT, recentNotificationLog } from "../message-db.ts";
import type { NotificationLogEntry } from "../../shared/notification.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** Whether an entry is in one request's list; `reader` is the person whose own read marks it reads and writes (a Team
 * Cloud: `read_by` on the feed's row, never sent; a mark made before stays read), absent where an entry has one mark. */
export type NotificationListing = ((entry: NotificationLogEntry) => boolean) & { reader?: string };

/** Opening a conversation reads the notifications its opener's list shows, so every open app of theirs drops them too:
 * in server mode only the opener's. */
export function readThreadNotifications(threadId: string, broadcast: (payload: Record<string, unknown>, options?: { person?: string }) => void,
  listed: NotificationListing): void {
  const { reader } = listed;
  const ids = recentNotificationLog(undefined, reader).filter((entry) => entry.threadId === threadId && !entry.read && listed(entry)).map((entry) => entry.id);
  if (!ids.length) return;
  const payload = { kind: "notifications.read", threadId, ids };
  if (reader === undefined) {
    markNotificationLogRead(ids);
    broadcast(payload);
  } else {
    markNotificationLogRead(ids, reader);
    broadcast(payload, { person: reader });
  }
}

/** One viewer's list: `seen` the conversations they may, `spend` whether money notices are theirs, `disk` whether the
 * data disk's warning is, `reaches` the asks. */
export function listingOf({ seen, spend, disk, reaches, reader }: {
  seen(threadId: string): boolean; spend: boolean; disk: boolean; reaches(entry: NotificationLogEntry): boolean; reader?: string;
}): NotificationListing {
  const listed = (entry: NotificationLogEntry) => (entry.kind !== "spend" || spend) && (entry.kind !== "disk" || disk)
    && (!entry.threadId || seen(entry.threadId)) && reaches(entry);
  return reader === undefined ? listed : Object.assign(listed, { reader });
}

/** Whether a notification is in a request's own list. `shown`: in server mode another person's private chat's
 * notifications are theirs alone, an admin's list included. `reaches`: an ask only its person. `reader`: in server mode
 * the person signed in, whose read marks are their own. */
export function notificationListedFor(shown: (auth: RequestAuth) => (threadId: string) => boolean = () => () => true,
  reaches: (auth: RequestAuth, entry: NotificationLogEntry) => boolean = () => true,
  reader: (auth: RequestAuth) => string | null = () => null) {
  return (auth: RequestAuth): NotificationListing => {
    return listingOf({ seen: shown(auth), spend: may(auth, "usage.manage"), disk: may(auth, "server.manage"), reaches: (entry) => reaches(auth, entry), reader: reader(auth) ?? undefined });
  };
}

export type NotificationListed = ReturnType<typeof notificationListedFor>;

export function createNotificationRoutes(deps: {
  recent(reader?: string): NotificationLogEntry[];
  markRead(ids: readonly string[], reader?: string): void;
  clear(ids: readonly string[], reader?: string): void;
} = {
  recent: (reader) => recentNotificationLog(undefined, reader),
  markRead: markNotificationLogRead,
  clear: clearNotificationLog,
}, listed: NotificationListed = notificationListedFor()): RouteHandler {
  const visible = (listing: NotificationListing) => deps.recent(listing.reader).filter(listing);
  const markRead = (ids: string[], reader: string | undefined) => (reader === undefined ? deps.markRead(ids) : deps.markRead(ids, reader));
  const clear = (ids: string[], reader: string | undefined) => (reader === undefined ? deps.clear(ids) : deps.clear(ids, reader));
  return async ({ res, url, path, method, auth, json }) => {
    if (method === "GET" && path === "/api/notifications") {
      return json(res, 200, { notifications: visible(listed(auth)).slice(0, NOTIFICATION_LOG_LIMIT) });
    }
    if (method !== "POST") return PASS;
    const listing = listed(auth);
    if (path === "/api/notifications/read-all") {
      const unread = visible(listing).filter((entry) => !entry.read).map((entry) => entry.id);
      if (unread.length) markRead(unread, listing.reader);
      return json(res, 200, { ok: true });
    }
    if (path === "/api/notifications/clear") {
      const raw = url.searchParams.get("before");
      const before = raw === null ? Infinity : Number(raw);
      if (raw !== null && !Number.isFinite(before)) return json(res, 400, { error: "before must be a time in milliseconds" });
      const ids = visible(listing).filter((entry) => entry.at < before).map((entry) => entry.id);
      if (ids.length) clear(ids, listing.reader);
      return json(res, 200, { ok: true });
    }
    const m = path.match(/^\/api\/notifications\/([\w-]+)\/read$/);
    if (!m) return PASS;
    if (!visible(listing).some((entry) => entry.id === m[1])) return json(res, 404, userError("serverError.notification.missing"));
    markRead([m[1]!], listing.reader);
    return json(res, 200, { ok: true });
  };
}
