// What a linked person writes in a messenger, as a message of theirs in the web: in their main conversation with the
// bot, by the same way in as the screen's (ADR 0035). Their own words are their request. What they forward, and any
// file, is someone else's: it is quoted apart, and the conversation is marked as having read from outside (ADR 0022).
import { BOT_HELD_CODE, BOT_PAUSED_CODE } from "../../shared/bot-limit.ts";
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import { messengerSendId } from "../messenger-lines.ts";
import type { Received, ReceivedMessage } from "../messengers/intake.ts";
import { personKeyOf } from "../person-key.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";

export interface MessengerPersonDeps {
  store: Pick<Store, "messagesFor" | "appendMessage">;
  /** By key; null for anyone not active. */
  person(key: string): { name: string; email: string } | null;
  /** Where the person talks with the bot, opened when there is none. Null when there is no such bot. */
  conversation(key: string, botId: string): string | null;
  send(input: DirectSendInput): Promise<DirectSendReceipt>;
  /** Whether it waits in the conversation's queue. */
  queued(botId: string, threadId: string, sendId: string): boolean;
  /** The line of the web that a message of the bot in the messenger is. */
  answeredLine(conversation: string, key: string): string | null;
  readOutside(threadId: string): void;
  /** The fixed notices of this conversation (messengers/notices.ts). */
  waits(conversation: string, botId: string): void;
  failed(conversation: string, botId: string): void;
  language(threadId: string): string | undefined;
}

const TRIES = 3;
const REMEMBERED = 1_000;
/** A pause and a restart end by themselves, however long they take. */
const PAUSED: ReadonlySet<unknown> = new Set([BOT_HELD_CODE, BOT_PAUSED_CODE]);
const OVER: ReadonlySet<unknown> = new Set(["serverError.send.cancelled", "serverError.send.idReused"]);

const quoted = (text: string) => text.split(/\r\n|\r|\n/).map((line) => `> ${line}`).join("\n");
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 120);

export function createMessengerPerson(deps: MessengerPersonDeps) {
  const { store } = deps;
  /** What is being handed over now, by the conversation of the web. */
  const handing = new Map<string, { conversation: string; bot: string }>();
  const tries = new Map<string, number>(), told = new Set<string>();

  function wordsOf(threadId: string, message: ReceivedMessage): string {
    const language = deps.language(threadId), text = (message.text ?? message.choice ?? "").trim();
    const files = (message.media ?? []).map((file) => serverLine(language, "server.messengers.fileNotRead", { name: oneLine(file.name ?? "") || file.mime || file.kind }));
    const said = text && message.forwarded ? `${serverLine(language, "server.messengers.forwardedText")}\n${quoted(text)}` : text;
    return [said, ...files].filter(Boolean).join("\n\n");
  }

  function noteChanges(threadId: string, changes: Received["changes"]): void {
    const language = deps.language(threadId);
    for (const { text } of changes) {
      const words = text === null ? serverLine(language, "server.messengers.deletedLater") : serverLine(language, "server.messengers.changedLater", { text: text.trim() });
      store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${words}`, ok: true } });
    }
  }

  function repliedTo(threadId: string, conversation: string, key: string | undefined): Message | undefined {
    if (key === undefined) return undefined;
    const own = messengerSendId(key), answered = deps.answeredLine(conversation, key);
    return store.messagesFor(threadId).find((line) => line.sendId === own || line.id === answered);
  }

  /** Returns when there is nothing left to try, and throws for the message to come again. */
  function refused(error: unknown, key: string, { conversation, bot }: Received): void {
    const { code: own, errorKey, body } = Object(error) as { code?: unknown; errorKey?: unknown; body?: { code?: unknown } }, code = body?.code ?? own;
    if (OVER.has(errorKey)) return;
    if (PAUSED.has(code)) {
      if (!told.has(key)) deps.waits(conversation, bot);
      told.add(key);
      if (told.size > REMEMBERED) told.delete(told.values().next().value!);
      throw error;
    }
    if (code === "restarting") throw error;
    const tried = (tries.get(key) ?? 0) + 1;
    if (code !== "spend_cap" && tried < TRIES) {
      tries.set(key, tried);
      throw error;
    }
    tries.delete(key);
    deps.failed(conversation, bot);
  }

  return {
    async deliver(item: Received): Promise<void> {
      const { conversation, bot, messages, changes } = item;
      const key = "person" in item.who ? personKeyOf(item.who.person) : null, person = key === null ? null : deps.person(key);
      const threadId = key === null || !person ? null : deps.conversation(key, bot);
      if (key === null || !person || threadId === null) throw new Error("There is no conversation for this message.");
      if (changes.length) noteChanges(threadId, changes);
      const first = messages[0], text = messages.map((message) => wordsOf(threadId, message)).filter(Boolean).join("\n\n");
      if (!first || !text) return;
      const sendId = messengerSendId(first.key);
      if (store.messagesFor(threadId).some((line) => line.sendId === sendId) || deps.queued(bot, threadId, sendId)) return;
      if (messages.some((message) => message.forwarded)) deps.readOutside(threadId);
      const replyTo = repliedTo(threadId, conversation, messages.find((message) => message.replyTo !== undefined)?.replyTo);
      handing.set(threadId, { conversation, bot });
      try {
        await deps.send({
          botId: bot, threadId, text, sendId, ...(replyTo ? { replyTo } : {}), sender: { name: person.name, id: key },
          trigger: { kind: "user", email: person.email, label: person.name }, personPresent: true,
        });
        tries.delete(first.key);
        told.delete(first.key);
      } catch (error) {
        refused(error, first.key, item);
      } finally { handing.delete(threadId); }
    },

    /** Work in this conversation found every place taken (waiting-order.ts says it once for each). */
    workWaits(threadId: string): void {
      const from = handing.get(threadId);
      if (from) deps.waits(from.conversation, from.bot);
    },
  };
}
