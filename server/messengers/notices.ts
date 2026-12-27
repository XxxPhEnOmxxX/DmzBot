// What the server itself says in a conversation, always one of these fixed texts, in the language of who reads it.
import { serverLine, type LineLanguage, type ServerLineKey } from "../server-lines.ts";
import type { IntakeNotice } from "./intake.ts";
import type { OutItem } from "./outbox.ts";

const LINES = {
  offered: "server.messengers.codeOffered", linked: "server.messengers.accountLinked", taken: "server.messengers.accountTaken",
  limit: "server.messengers.tooManyTries", refused: "server.messengers.nobodyAnswers",
} as const satisfies Record<IntakeNotice, ServerLineKey>;

export interface NoticeDeps {
  enqueue(item: OutItem): string;
  /** Who the conversation is with, when linked. */
  personIn(conversation: string): string | null;
  language: LineLanguage;
}

export function createNotices({ enqueue, personIn, language }: NoticeDeps) {
  const words = (conversation: string, key: ServerLineKey) => serverLine(language(personIn(conversation) ?? undefined), key);
  return {
    say(conversation: string, what: IntakeNotice): void {
      enqueue({ conversation, purpose: "notice", text: words(conversation, LINES[what]) });
    },
    /** The work asked for in this conversation waits for its turn (I7). Once for each wait: whoever calls it counts. */
    waiting(conversation: string, bot: string): void {
      const person = personIn(conversation);
      enqueue({ conversation, purpose: "notice", bot, ...(person === null ? {} : { person }), text: words(conversation, "server.messengers.workWaits") });
    },
  };
}
export type Notices = ReturnType<typeof createNotices>;
