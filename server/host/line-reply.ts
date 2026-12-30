// What whoever took a line over writes there to who the line is with (spec 2026-12-27-84, section 12): kept in the
// conversation under their name, sent on by the messenger it came by, and there for the bot to read once it has the line
// again. No turn begins.
import type { Message, Store } from "../store.ts";
import type { LineAccess } from "../work-lines/access.ts";
import type { Line } from "../work-lines/lines.ts";
import type { ResolvedSender } from "../../shared/wire.ts";
import type { OperatorStart } from "./messenger-operator.ts";

/** `not-taken`: nobody took it; `taken`: `by` another did. `conflict`: that id was of other words. `asked`,
 * `blocked`: they asked for no more messages, or an admin blocked them. */
export type LineReplied = { ok: true; repeated: boolean; thread: string; message: Message } | { ok: false; why: "missing" | "not-taken" | "no-session" | "conflict" | "asked" | "blocked" | "not-allowed" | "limit" } | { ok: false; why: "taken"; by: string };
export type LineReply = (person: string, line: string, text: string, sendId: string) => LineReplied;

export interface LineReplyDeps {
  line(id: string): Line | null;
  /** Every conversation the line had. */
  sessions(line: Line): readonly string[];
  /** Those that did not end, the one to speak in last. */
  open(line: Line): readonly string[];
  access: Pick<LineAccess, "allows" | "reachLine">;
  takenBy(id: string): { person: string } | null;
  store: Pick<Store, "bot" | "messagesFor" | "appendMessage">;
  personName(key: string): string | null | undefined;
  /** Sends it on to who the line is with, where they wrote from. */
  outside(botId: string, threadId: string, message: Message): void;
  /** Whether it was put on its way before, whatever became of it. */
  isOut(threadId: string, message: string): boolean;
  /** Why who the line is with is not to be written to. */
  barred(line: Line): "asked" | "blocked" | null;
  /** A conversation with who the line is with when none is open: what goes there is a start. Only a contact's line has one. */
  begin?(line: Line, person: string): OperatorStart;
  /** The conversation has lines no turn read. */
  wrote(botId: string, threadId: string): void;
  acted(line: Line, person: string, thread: string): void;
}

/** What a message kept by its client's id is known by. Its own prefix: an id of the client's is never taken for a messenger's. */
const PREFIX = "operator-";
/** Shorter than what was sent is remembered (messengers/outbox.ts), so nothing goes twice for having been forgotten. */
const AGAIN_MS = 86_400_000;
/** Whether an operator wrote it to who the line is with, and not to guide the bot. */
export const isReply = ({ operator, sendId }: Pick<Message, "operator" | "sendId">): boolean => operator === "person" && sendId?.startsWith(PREFIX) === true;

/** From the look at what was sent to what is kept nothing waits, so the same id twice at once is one message. */
export function createLineReply({ line: lineOf, sessions, open, access, takenBy, store, personName, outside, isOut, barred, begin, wrote, acted }: LineReplyDeps): LineReply {
  return (person, id, words, clientId) => {
    const line = lineOf(id), text = words.trim(), sendId = `${PREFIX}${clientId}`;
    if (!line || access.allows({ person }, id, "guide") === null) return { ok: false, why: "missing" };
    const keeper = takenBy(id)?.person;
    for (const thread of sessions(line)) {
      const message = store.messagesFor(thread).find((one) => one.sendId === sendId && one.sender?.id === person);
      if (!message) continue;
      if (message.text !== text) return { ok: false, why: "conflict" };
      // The server stopped between keeping it and sending it.
      if (keeper === person && open(line).includes(thread) && Date.now() - message.at < AGAIN_MS && !isOut(thread, message.id)) outside(line.bot, thread, message);
      return { ok: true, repeated: true, thread, message };
    }
    if (keeper === undefined) return { ok: false, why: "not-taken" };
    if (keeper !== person) return { ok: false, why: "taken", by: keeper };
    // Before anything is kept: nothing of it waits to leave.
    const no = barred(line);
    if (no) return { ok: false, why: no };
    const now = open(line).at(-1), starts = now === undefined && line.origin === "contact" ? begin : undefined;
    if (now === undefined && !starts) return { ok: false, why: "no-session" };
    if (!access.reachLine({ person }, id, "guide").ok) return { ok: false, why: "missing" };
    const started = starts?.(line, person);
    if (started && !started.ok) return started;
    const thread = started ? started.thread : now!;
    const sender: ResolvedSender = { name: personName(person) ?? "", id: person };
    // Security invariant: `relayed`, so it is no request of the person whose line it is (turn-actor.ts, peer-provenance.ts).
    const message = store.appendMessage(thread, { role: "user", kind: "text", text, sender, relayed: true, operator: "person", sendId });
    wrote(line.bot, thread);
    acted(line, person, thread);
    if (started) started.send(message); else outside(line.bot, thread, message);
    return { ok: true, repeated: false, thread, message };
  };
}
