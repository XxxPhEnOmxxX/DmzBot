// What a bot that reads all of a group says there before it reads anything (spec 2026-12-27-96, section 9): a fixed text
// of the server. Security invariant: nothing not called for is read until the service has taken it.
import type { DatabaseSync } from "node:sqlite";

import type { MessengerGroups } from "../identity/messenger-groups.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { OutItem, Outcome } from "./outbox.ts";

/** How long what is read in a group is kept (U1). */
export const KEPT_DAYS = 30;
export const PRESENTATION = "presentation";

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
    if (message !== PRESENTATION) return;
    // Held back because the group now answers only who calls, it did not fail.
    if (state === "failed") { if (groups.group(conversation)?.mode !== "called") failed(conversation); }
    else if (groups.group(conversation)?.readsSince === null) groups.presented(conversation, now());
  });
  const waits = (group: string) => db.prepare("SELECT 1 FROM outbox WHERE conversation = ? AND message = ? AND state IN ('waiting', 'sending')").get(group, PRESENTATION) !== undefined;

  return {
    /** `again`: whoever decided asks for it to be said once more. */
    present(group: string, { again = false } = {}): void {
      const found = groups.group(group), [bot] = found?.bots ?? [], name = bot === undefined ? null : nameOf(bot);
      if (found?.state !== "active" || found.mode === null || found.mode === "called" || name === null) return;
      if ((!again && found.readsSince !== null) || !readsAll(group) || waits(group)) return;
      const line = found.mode === "acts" ? "server.messengers.group.introActs" : "server.messengers.group.intro";
      enqueue({ conversation: group, purpose: "to-group", bot: bot!, about: PRESENTATION, text: serverLine(language(undefined), line, { bot: name, days: KEPT_DAYS }) });
    },
  };
}
export type GroupPresentation = ReturnType<typeof createGroupPresentation>;
