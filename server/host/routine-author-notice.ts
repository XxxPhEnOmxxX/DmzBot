// Server mode: a routine that fails is also told to whoever wrote it (2026-12-17-07), and one of someone else's that is
// deferred is theirs to hear (2026-12-17-39). A pause for want of authority has its own notice (host/automation-notices.ts) and runs no more.
// The one place that keeps an author from hearing twice: `told` is who the failure already reaches, which for a brief
// routine on the author's own DmzBot is the author, told by their card.
// Security invariant: the copy carries the routine's name and never the failure's words, which can name the owner's
// provider account or quote their conversation; the conversation is linked only for an author who reads it.
import { buildNotification, type Notification } from "../notify.ts";
import type { BotRecord } from "../store.ts";

type RoutineNotice = "routine-failed" | "routine-deferred";

export interface RoutineAuthorNoticeDeps {
  isActive(person: string): boolean;
  reads(person: string, threadId: string): boolean;
  notify(notification: Notification): void;
  /** A line in the person's own inbox, which sends its one notification. */
  deliver(to: string, delivery: { kind: "notice"; from: { name: string; botId: string }; text: string; title: string; notify: RoutineNotice }): unknown;
}

export function tellRoutineAuthor(deps: RoutineAuthorNoticeDeps, failed: {
  routine: { createdBy?: string; pausedReason?: unknown; name: string } | undefined;
  bot: BotRecord; threadId: string;
  /** Who the failure already reaches. */
  told: string | null;
  kind?: RoutineNotice;
}): void {
  const { routine, bot, threadId } = failed, author = routine?.createdBy;
  if (!routine || !author || routine.pausedReason !== undefined || author === failed.told || !deps.isActive(author)) return;
  const kind = failed.kind ?? "routine-failed", notification = buildNotification(kind, bot, threadId, routine.name, { avatarUrl: bot.avatarUrl });
  if (!notification) return;
  if (deps.reads(author, threadId)) deps.notify({ ...notification, forPerson: author });
  else deps.deliver(author, {
    kind: "notice", from: { name: bot.name, botId: bot.id }, text: `${notification.title}: ${routine.name}`, title: notification.title, notify: kind,
  });
}

/** A run waiting behind a busy bot. `kept`: it is someone else's and the usual notice would not reach them, so its
 * author hears by name and nobody else does. */
export function tellDeferredRun(deps: RoutineAuthorNoticeDeps, run: {
  kept: boolean; routine: { createdBy?: string; pausedReason?: unknown; name: string } | undefined; bot: BotRecord; threadId: string; detail: string;
}): void {
  if (run.kept) return tellRoutineAuthor(deps, { routine: run.routine, bot: run.bot, threadId: run.threadId, told: null, kind: "routine-deferred" });
  const notification = buildNotification("routine-deferred", run.bot, run.threadId, run.detail);
  if (notification) deps.notify(notification);
}

/** A run whose question expired while its responsible is gone or unknown is told to whoever manages bots. `private`: the
 * automation lives in someone's private chat, so its name stays out. */
export function tellBotManagers(deps: Pick<RoutineAuthorNoticeDeps, "isActive" | "deliver">, failed: {
  routine: { createdBy?: string; name: string } | undefined; bot: BotRecord; managers: string[]; private: boolean;
}): void {
  const { routine, bot } = failed;
  if (routine?.createdBy && deps.isActive(routine.createdBy)) return;
  const notification = buildNotification("routine-failed", bot, "", routine?.name ?? "");
  if (!notification) return;
  const text = routine && !failed.private ? `${notification.title}: ${routine.name}` : notification.title;
  for (const manager of failed.managers) deps.deliver(manager, {
    kind: "notice", from: { name: bot.name, botId: bot.id }, text, title: notification.title, notify: "routine-failed",
  });
}
