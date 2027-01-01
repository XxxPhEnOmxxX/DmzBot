// What a bot that reads all of a group says there before it reads anything (spec 2026-12-27-96, section 9): a fixed text
// of the server. Security invariant: nothing not called for is read until the service has taken it.
import type { DatabaseSync } from "node:sqlite";

import type { GroupMode } from "../../shared/messengers.ts";
import type { MessengerGroups } from "../identity/messenger-groups.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { OutItem, Outcome } from "./outbox.ts";

/** How long what is read in a group is kept (U1). */
export const KEPT_DAYS = 30;
/** What a presentation is in the outbox, which says the mode its text is of: one written for another mode says nothing now. */
export const presentationOf = (mode: GroupMode) => (mode === "acts" ? "presentation-acts" : "presentation");
export const isPresentation = (message: string | undefined): boolean => message === "presentation" || message === "presentation-acts";

export interface GroupPresentationDeps {
  db: DatabaseSync;
  enqueue(item: OutItem): string;
  onOutcome(listener: (outcome: Outcome) => void): () => void;
  groups: Pick<MessengerGroups, "group" | "presented">;
  /** Whether the service shows the bot all that is written there. */
  readsAll(group: string): boolean;
  nameOf(bot: string): string | null;
  language: LineLanguage;
  /** It did not leave. */
  failed(group: string): void;
  now?(): number;
}

export function createGroupPresentation({ db, enqueue, onOutcome, groups, readsAll, nameOf, language, failed, now = Date.now }: GroupPresentationDeps) {
  onOutcome(({ conversation, message, state }) => {
    if (!isPresentation(message)) return;
    const found = groups.group(conversation);
    // Security: only the text of the mode it is in now starts it. Held back because the mode changed, it did not fail.
    if (!found?.mode || found.mode === "called" || message !== presentationOf(found.mode)) return;
    if (state === "failed") failed(conversation);
    else if (found.readsSince === null) groups.presented(conversation, now());
  });
  const waits = (group: string, about: string) => db.prepare("SELECT 1 FROM outbox WHERE conversation = ? AND message = ? AND state IN ('waiting', 'sending')").get(group, about) !== undefined;

  return {
    /** `again`: whoever decided asks for it to be said once more. */
    present(group: string, { again = false } = {}): void {
      const found = groups.group(group), [bot] = found?.bots ?? [], name = bot === undefined ? null : nameOf(bot);
      if (found?.state !== "active" || found.mode === null || found.mode === "called" || name === null) return;
      const about = presentationOf(found.mode);
      if ((!again && found.readsSince !== null) || !readsAll(group) || waits(group, about)) return;
      const line = found.mode === "acts" ? "server.messengers.group.introActs" : "server.messengers.group.intro";
      enqueue({ conversation: group, purpose: "to-group", bot: bot!, about, text: serverLine(language(undefined), line, { bot: name, days: KEPT_DAYS }) });
    },
  };
}
export type GroupPresentation = ReturnType<typeof createGroupPresentation>;
