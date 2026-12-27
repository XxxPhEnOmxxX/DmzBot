// How the server tells a person's line that came through a messenger (ADR 0035) from one written on the web: by the id
// it was sent with, which is made from a keyed reference of the message at the service (messengers/intake.ts).
// Security: anyone may write the prefix. It only ever takes permissions away; where an answer goes is asked of
// messengers.db by the reference, which cannot be guessed.
const PREFIX = "messenger-";

export const messengerSendId = (key: string): string => `${PREFIX}${key}`;
export const messengerKeyOf = (sendId: string | undefined): string | null => (sendId?.startsWith(PREFIX) ? sendId.slice(PREFIX.length) : null);
/** The id under which the server sends a line again by itself. Security invariant: a messenger's stays the messenger's, so
 * its turn gets no more than the first one had; any other is a new line, with no id. */
export const sentAgainAs = (line: { sendId?: string }): string | undefined => (cameByMessenger(line) ? line.sendId : undefined);
export const cameByMessenger = (line: { sendId?: string } | undefined): boolean => messengerKeyOf(line?.sendId) !== null;
