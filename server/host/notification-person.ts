// Whose private chat a notification is about, written on it as it goes out: the feed keeps and reads each person's apart
// (message-db.ts).
import type { Notification } from "../../shared/notification.ts";
import { audienceMember, type Audience } from "../audience.ts";

/** Security invariant: only a real account's key is written. A chat that lost its person is private to a marker that
 * names nobody, and naming the marker would hide the notification from whoever manages bots, who reads that chat. */
export function notificationWithPerson(notification: Notification, deps: { audienceOf(threadId: string): Audience; isPerson(key: string): boolean }): Notification {
  if (notification.forPerson || !notification.threadId) return notification;
  const person = audienceMember(deps.audienceOf(notification.threadId));
  return person !== null && deps.isPerson(person) ? { ...notification, forPerson: person } : notification;
}
