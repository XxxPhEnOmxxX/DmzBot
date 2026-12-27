// Server mode: one person's notification list without a session of theirs, for their own DmzBot's tools. The same rule as
// the app's list (routes/notifications.ts), from the people directory as it is now.
import type { AskViewer } from "../ask-routing.ts";
import type { Viewer } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { listingOf, type NotificationListing } from "../routes/notifications.ts";
import type { NotificationLogEntry } from "../../shared/notification.ts";

export function createPersonNotificationListing(deps: {
  people: Pick<PeopleDirectory, "byKey" | "permissionsOf">;
  visibleTo(viewer: Viewer): { hides(threadId: string): boolean };
  reaches(viewer: AskViewer, entry: NotificationLogEntry): boolean;
}) {
  /** Null for anyone unknown, not active or without a profile. */
  return (key: string): NotificationListing | null => {
    const person = deps.people.byKey(key), permissions = deps.people.permissionsOf(key);
    if (!person || !permissions) return null;
    const manages = permissions.has("bots.manage");
    const visible = deps.visibleTo({ kind: "member", email: person.email, person: key, ...(manages ? { manages: true as const } : {}) });
    return listingOf({
      seen: (threadId) => !visible.hides(threadId),
      spend: permissions.has("usage.manage"),
      disk: permissions.has("server.manage"),
      reaches: (entry) => deps.reaches({ person: key, admin: manages }, entry),
      reader: key,
    });
  };
}
