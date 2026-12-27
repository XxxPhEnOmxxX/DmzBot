import { MAIN_THREAD_TITLE, SHARED_CHAT_TITLE } from "../../shared/wire";
import { t } from "./i18n";

/** Localize the factory title while preserving titles chosen by the user. */
export function localizedTaskTitle(title: string): string {
  if (title === SHARED_CHAT_TITLE) return t("task.sharedChat");
  if (title === MAIN_THREAD_TITLE) return t("task.mainThread");
  // "New task" and "New thread" are what the server stores until the first message names the thread.
  return title === "New task" || title === "New thread" ? t("task.untitledChat") : title;
}
