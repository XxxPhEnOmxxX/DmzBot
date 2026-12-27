// What a click on a notification does, the same from the bell and from the system's own notification.
import type { NotificationLogEntry } from "../../shared/notification";
import { api } from "./api";
import type { Action } from "./store";
import { openBot, openThread } from "./thread-navigation";

/** Marks entries read on the server; if that fails, reloads the feed so the UI shows what the server has. */
export async function postNotificationRead(path: string, dispatch: (action: Action) => void): Promise<void> {
  try {
    await api(path, { method: "POST" });
    return;
  } catch {
    // The resync below shows what the server kept.
  }
  try {
    const { notifications } = await api<{ notifications?: unknown }>("/api/notifications");
    if (Array.isArray(notifications)) dispatch({ type: "notificationsHydrated", notifications });
  } catch {
    // Offline: the next hydration corrects the badge.
  }
}

export function markNotificationRead(dispatch: (action: Action) => void, id: string): void {
  dispatch({ type: "notificationRead", id });
  void postNotificationRead(`/api/notifications/${id}/read`, dispatch);
}

/** A spend alert that names no conversation, or a disk or backup warning (server mode): nothing to look for, so it never says that
 * one is gone. */
export function namesNoConversation(entry: Pick<NotificationLogEntry, "kind" | "threadId">): boolean {
  return entry.kind === "disk" || entry.kind === "backup" || (entry.kind === "spend" && !entry.threadId);
}

/** Goes where the notification points: its thread, or, for an alert that names none, its bot when this person has it. */
export function openNotification(
  dispatch: (action: Action) => void,
  entry: Pick<NotificationLogEntry, "kind" | "botId" | "threadId">,
  state: Parameters<typeof openThread>[2],
  threadsShown: boolean,
): void {
  if (!namesNoConversation(entry)) {
    openThread(dispatch, { botId: entry.botId, threadId: entry.threadId }, state, threadsShown);
    return;
  }
  const bot = state.bots.find((candidate) => candidate.id === entry.botId);
  if (bot) openBot(dispatch, bot, threadsShown);
}
