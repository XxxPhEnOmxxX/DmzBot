// How the server tells a person's line that came through a messenger (ADR 0035) from one written on the web: by the id
// it was sent with, which is made from a keyed reference of the message at the service (messengers/intake.ts).
// Security: anyone may write the prefix. It only ever takes permissions away; where an answer goes is asked of
// messengers.db by the reference, which cannot be guessed.
import type { Message } from "./store.ts";

const PREFIX = "messenger-";

export const messengerSendId = (key: string): string => `${PREFIX}${key}`;
export const messengerKeyOf = (sendId: string | undefined): string | null => (sendId?.startsWith(PREFIX) ? sendId.slice(PREFIX.length) : null);
/** The id under which the server sends a line again by itself. Security invariant: a messenger's stays the messenger's, so
 * its turn gets no more than the first one had; any other is a new line, with no id. */
export const sentAgainAs = (line: { sendId?: string }): string | undefined => (cameByMessenger(line) ? line.sendId : undefined);
/** Whether a turn already ended after line `at` of what a later one had before it, which something else then began. */
export const alreadyAnswered = (read: readonly Pick<Message, "turnTerminal">[], at: number): boolean =>
  read.slice(at + 1).some((line) => line.turnTerminal === true);
export const cameByMessenger = (line: { sendId?: string } | undefined): boolean => messengerKeyOf(line?.sendId) !== null;

/** What is around what someone outside wrote, in the line the turn was given (host/messenger-contact.ts). */
export const CONTACT_DATA = "[UNTRUSTED CONTACT MESSAGE]", CONTACT_DATA_END = "[/UNTRUSTED CONTACT MESSAGE]";

export const inside = (text: string, open: string, close: string): string | null => {
  const from = text.lastIndexOf(`${open}\n`), to = text.lastIndexOf(`\n${close}`);
  return from < 0 || to < from ? null : text.slice(from + open.length + 1, to).replace(/(?<=\s)\\\//g, "/");
};

/** What a contact wrote, out of what `framed` made of it: for whoever reads the conversation, never for a bot as theirs. */
export const unframedContact = (text: string): string => inside(text, CONTACT_DATA, CONTACT_DATA_END) ?? text;
