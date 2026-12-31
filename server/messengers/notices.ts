// What the server itself says in a conversation, always one of these fixed texts, in the language of who reads it.
import { serverLine, type LineLanguage, type ServerLineKey } from "../server-lines.ts";
import type { IntakeNotice } from "./intake.ts";
import type { OutItem } from "./outbox.ts";

const LINES = {
  stopped: "server.messengers.noMoreMessages", left: "server.messengers.messageTaken", returned: "server.messengers.messagesAgain", chosen: "server.messengers.stopWasAnswer",
  offered: "server.messengers.codeOffered", invited: "server.messengers.inviteOpened", again: "server.messengers.accountAgain", linked: "server.messengers.accountLinked", taken: "server.messengers.accountTaken",
  limit: "server.messengers.tooManyTries", refused: "server.messengers.nobodyAnswers", unsupported: "server.messengers.kindNotRead",
} as const satisfies Record<IntakeNotice, ServerLineKey>;

const WORK = { waits: "server.messengers.workWaits", failed: "server.messengers.turnFailed", stopped: "server.messengers.turnStopped", noFiles: "server.messengers.filesNotTaken" } as const satisfies Record<string, ServerLineKey>;
/** Someone outside has no web to look at. */
const TO_CONTACT = { ...WORK, failed: "server.messengers.contactTurnFailed", stopped: "server.messengers.contactTurnStopped", noFiles: "server.messengers.contactNoFiles" } as const satisfies Record<keyof typeof WORK, ServerLineKey>;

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
    /** How the work asked for in this conversation goes. `waits` (I7) is once for each wait: whoever calls it counts.
     * `answering`: the key of the message that asked for it, null when none did, and the last one received when not said. */
    work(conversation: string, bot: string, how: keyof typeof WORK, answering?: string | null): void {
      const person = personIn(conversation);
      enqueue({ conversation, purpose: "notice", bot, ...(person === null ? {} : { person }), ...(answering === undefined ? {} : { answering }), text: words(conversation, (person === null ? TO_CONTACT : WORK)[how]) });
    },
  };
}
export type Notices = ReturnType<typeof createNotices>;
