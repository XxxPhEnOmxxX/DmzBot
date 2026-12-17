// Server mode: a routine that fails is also told to whoever wrote it (2026-12-17-07). The owner of the bot hears as
// before; a pause for want of authority has its own notice (host/automation-notices.ts) and runs no more.
// The one place that keeps an author from hearing twice: `told` is who the failure already reaches, which for a brief
// routine on the author's own DmzBot is the author, told by their card.
// Security invariant: the copy carries the routine's name and never the failure's words, which can name the owner's
// provider account or quote their conversation; the conversation is linked only for an author who reads it.
import { buildNotification, type Notification } from "../notify.ts";
import type { BotRecord } from "../store.ts";

export interface RoutineAuthorNoticeDeps {
  isActive(person: string): boolean;
  reads(person: string, threadId: string): boolean;
  notify(notification: Notification): void;
  /** A line in the person's own inbox, which sends its one notification. */
  deliver(to: string, delivery: { kind: "notice"; from: { name: string; botId: string }; text: string; title: string; notify: "routine-failed" }): unknown;
}

export function tellRoutineAuthor(deps: RoutineAuthorNoticeDeps, failed: {
  routine: { createdBy?: string; pausedReason?: unknown; name: string } | undefined;
  bot: BotRecord; threadId: string;
  /** Who the failure already reaches. */
  told: string | null;
}): void {
  const { routine, bot, threadId } = failed, author = routine?.createdBy;
  if (!routine || !author || routine.pausedReason !== undefined || author === failed.told || !deps.isActive(author)) return;
  const notification = buildNotification("routine-failed", bot, threadId, routine.name, { avatarUrl: bot.avatarUrl });
  if (!notification) return;
  if (deps.reads(author, threadId)) deps.notify({ ...notification, forPerson: author });
  else deps.deliver(author, {
    kind: "notice", from: { name: bot.name, botId: bot.id }, text: `${notification.title}: ${routine.name}`, title: notification.title, notify: "routine-failed",
  });
}
