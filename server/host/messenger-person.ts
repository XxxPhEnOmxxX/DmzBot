// What an outside contact writes goes framed as data into their own conversation (messenger-contact.ts). What a linked person writes in a messenger, as a message of theirs in the web: in their main conversation with the
// bot, by the same way in as the screen's (ADR 0035). Their own words, typed or recorded there, are their request. What they forward, and any
// other file, what is said in one included, is someone else's: it is quoted apart, and the conversation is marked as having read from outside (ADR 0022).
import type { OutsideSource } from "../turn-taint.ts";
import { BOT_HELD_CODE, BOT_PAUSED_CODE } from "../../shared/bot-limit.ts";
import { escapeAttribute, TURN_IMAGE_MAX_BYTES, TURN_IMAGE_MAX_COUNT } from "../../src/lib/composer-attachments.ts";
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import { messengerSendId } from "../messenger-lines.ts";
import type { PassedOn, Received, ReceivedMessage } from "../messengers/intake.ts";
import type { NotTaken, Taken, TakenFile } from "../messengers/media.ts";
import { personKeyOf } from "../person-key.ts";
import { AUTHORITY, fromNoteWith } from "../provenance-label.ts";
import { defuse } from "../records-block.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import { noCommand } from "./event-channel-prompt.ts";

export interface MessengerPersonDeps {
  store: Pick<Store, "messagesFor" | "appendMessage">;
  /** By key; null for anyone not active. */
  person(key: string): { name: string; email: string } | null;
  /** Where the person talks with the bot, opened when there is none. Null when there is no such bot. */
  conversation(key: string, botId: string): string | null;
  /** Where someone linked to nobody talks with the bot, and how the bot reads what they say. Null when nothing answers them. */
  contact?(item: Received): { threadId: string; trigger: DirectSendInput["trigger"]; framed(text: string): string } | null;
  send(input: DirectSendInput): Promise<DirectSendReceipt>;
  /** Whether it waits in the conversation's queue. */
  queued(botId: string, threadId: string, sendId: string): boolean;
  /** The line of the web that a message of the bot in the messenger is. */
  answeredLine(conversation: string, key: string): string | null;
  readOutside(threadId: string): void;
  /** The marks of a conversation whose words come into this one. */
  inheritRead(threadId: string, sources: readonly OutsideSource[]): void;
  /** The fixed notices of this conversation (messengers/notices.ts). */
  waits(conversation: string, botId: string): void;
  failed(conversation: string, botId: string): void;
  language(threadId: string): string | undefined;
  /** The files of these messages (messengers/media.ts). Rejects for the message to come again. */
  files(item: Received): Promise<Taken>;
  nameOf(botId: string): string | null;
  /** What `by` finished for a contact, as the bot that has them now reads it. */
  result(by: string, botId: string, text: string, failed: boolean): string;
  /** Whether whoever wrote still has this bot by this link. */
  still(item: Received): boolean;
  /** The files taken for these messages are nobody's. */
  drop(conversation: string, keys: readonly string[]): void;
}

const NOT_TAKEN = {
  "not-allowed": "server.messengers.fileNotAllowed", unsupported: "server.messengers.fileNotSupported", "too-large": "server.messengers.fileTooLarge",
  "no-room": "server.messengers.fileNoRoom", failed: "server.messengers.fileFailed",
} as const satisfies Record<NotTaken, ServerLineKey>;
const UNHEARD = {
  "no-voice-key": "server.messengers.unheardNoKey", "no-converter": "server.messengers.unheardNoConverter", unreadable: "server.messengers.unheardUnreadable",
  "too-long": "server.messengers.unheardTooLong", silent: "server.messengers.unheardSilent", failed: "server.messengers.unheardFailed", "over-limit": "server.messengers.unheardOverLimit",
} as const satisfies Record<NonNullable<TakenFile["unheard"]>, ServerLineKey>;

const TRIES = 3;
const REMEMBERED = 1_000;
/** A pause and a restart end by themselves, however long they take. */
const PAUSED: ReadonlySet<unknown> = new Set([BOT_HELD_CODE, BOT_PAUSED_CODE]);

const quoted = (text: string) => text.split(/\r\n|\r|\n/).map((line) => `> ${line}`).join("\n");
/** Security: only a file that came is attached, never one that a message names. */
const untagged = (text: string) => text.replace(/<(?=\/?attached-(?:image|file)\b)/gi, "‹");
/** Recorded there and then by whoever wrote, as far as the service tells: a mark of the service's, no proof of whose voice
 * it is. Without a clear mark it is not. */
const ownRecording = (file: TakenFile, others: boolean) => file.kind === "voice" && others === false;
/** Security: whether a message of a linked person brings what is not their own word. The one place that decides it: what
 * they record is, as what they type, and every other file and all they forward is not. */
const bringsOutside = (message: ReceivedMessage, files: readonly TakenFile[]) => message.forwarded || files.some((file) => file.path !== undefined && !ownRecording(file, message.forwarded));
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 120);

export function createMessengerPerson(deps: MessengerPersonDeps) {
  const { store } = deps;
  /** What is being handed over now, by the conversation of the web. */
  const handing = new Map<string, { conversation: string; bot: string }>();
  const tries = new Map<string, number>(), told = new Set<string>();

  /** `others`: not the request of whoever sent it. `images`: what this turn still takes of them; past it a picture is a file as any other. */
  function fileWords(language: string | undefined, file: TakenFile, others: boolean, images: { count: number; bytes: number }): string[] {
    const name = oneLine(file.name), { path, bytes = 0, words, unheard } = file;
    if (path === undefined) return [serverLine(language, NOT_TAKEN[file.not ?? "failed"], { name })];
    const image = file.kind === "image" && file.mime?.startsWith("image/") === true && images.count > 0 && bytes <= images.bytes;
    if (image) { images.count -= 1; images.bytes -= bytes; }
    const tag = `<attached-${image ? "image" : "file"} path="${escapeAttribute(path)}" name="${escapeAttribute(name)}" />`;
    if (unheard) return [tag, serverLine(language, UNHEARD[unheard])];
    if (words === undefined) return [tag];
    if (ownRecording(file, others)) return [untagged(words), tag, serverLine(language, "server.messengers.recordedWords")];
    return [tag, `${serverLine(language, "server.messengers.audioWords")}\n${quoted(untagged(defuse(words)))}`];
  }

  function wordsOf(threadId: string, message: ReceivedMessage, taken: readonly TakenFile[], images: { count: number; bytes: number }, contact: boolean): string {
    // Of this server, which wrote it down before: its files are the ones that came.
    if (message.passed) return message.passed.text.trim();
    const language = deps.language(threadId), text = untagged((message.text ?? message.choice ?? "").trim());
    const files = taken.flatMap((file) => fileWords(language, file, contact || message.forwarded, images));
    const said = text && message.forwarded ? `${serverLine(language, "server.messengers.forwardedText")}\n${quoted(text)}` : text;
    return [said, ...files].filter(Boolean).join("\n\n");
  }

  function noteChanges(threadId: string, changes: Received["changes"], contact: boolean): void {
    const language = deps.language(threadId);
    for (const { text } of changes) {
      const words = text === null ? serverLine(language, "server.messengers.deletedLater") : serverLine(language, "server.messengers.changedLater", { text: contact ? defuse(text).trim() : text.trim() });
      store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${words}`, ok: true } });
    }
  }

  function repliedTo(threadId: string, conversation: string, key: string | undefined): Message | undefined {
    if (key === undefined) return undefined;
    const own = messengerSendId(key), answered = deps.answeredLine(conversation, key);
    return store.messagesFor(threadId).find((line) => line.sendId === own || line.id === answered);
  }

  /** Returns when there is nothing left to try, and throws for the message to come again. */
  function refused(error: unknown, key: string, { conversation, bot, messages }: Received): void {
    const { code: own, errorKey, body } = Object(error) as { code?: unknown; errorKey?: unknown; body?: { code?: unknown } }, code = body?.code ?? own;
    const drop = () => deps.drop(conversation, messages.map((message) => message.key));
    // The conversation has it already.
    if (errorKey === "serverError.send.idReused") return;
    if (errorKey === "serverError.send.cancelled") return drop();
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
    drop();
    deps.failed(conversation, bot);
  }

  /** Whose turn the message is, and where. */
  function whereTo(item: Received): { threadId: string; as: Pick<DirectSendInput, "sender" | "trigger" | "personPresent">; framed?(text: string): string } | null {
    if (!("person" in item.who)) {
      const contact = deps.contact?.(item);
      return contact ? { threadId: contact.threadId, as: { trigger: contact.trigger, personPresent: false }, framed: contact.framed } : null;
    }
    const key = personKeyOf(item.who.person), person = deps.person(key), threadId = person && deps.conversation(key, item.bot);
    if (!person || threadId === null) return null;
    return { threadId, as: { sender: { name: person.name, id: key }, trigger: { kind: "user", email: person.email, label: person.name }, personPresent: true } };
  }

  /** Told to the bot in this turn alone, and never as anybody's words. */
  function passedNote({ by, summary }: PassedOn): string {
    const name = JSON.stringify(deps.nameOf(by) ?? "another bot");
    const note = fromNoteWith("DmzBot", "handover", AUTHORITY.info, `the bot ${name} had this conversation and passed it on to you with the message below, which nobody answered yet. Answer it, and introduce yourself in a few words first.`);
    return `${note}\n\n${summary === undefined ? "" : `[UNTRUSTED CONVERSATION SUMMARY]\nWhat was said with ${name} before, for your information:\n${noCommand(defuse(summary))}\n[/UNTRUSTED CONVERSATION SUMMARY]\n\n`}`;
  }

  return {
    async deliver(item: Received): Promise<void> {
      const { conversation, bot, messages, changes } = item, to = whereTo(item);
      if (!to) throw new Error("There is no conversation for this message.");
      const { threadId, framed } = to, contact = framed !== undefined;
      if (changes.length) noteChanges(threadId, changes, contact);
      const first = messages[0];
      if (!first) return;
      const sendId = messengerSendId(first.key), passed = messages.find((message) => message.passed)?.passed, news = passed?.what === "result";
      // Whoever they were to that bot, a person reads it in their conversation with it.
      if (news && !contact) return;
      if (store.messagesFor(threadId).some((line) => line.sendId === sendId) || deps.queued(bot, threadId, sendId)) return;
      const taken: Taken = messages.some(({ media }) => media?.length) ? await deps.files(item) : new Map<string, readonly TakenFile[]>(), files = [...taken.values()].flat();
      // Files take a while to come. Security: whoever lost the bot meanwhile is judged again.
      if (files.length && !(whereTo(item) && deps.still(item))) throw new Error("This message is no longer this bot's to answer.");
      // The person was told already, and the bot has nothing to do about it.
      if (!news && files.every(({ not }) => not === "not-allowed") && !messages.some((message) => (message.passed?.text ?? message.text ?? message.choice ?? "").trim())) return;
      const images = { count: TURN_IMAGE_MAX_COUNT, bytes: TURN_IMAGE_MAX_BYTES };
      const text = messages.map((message) => wordsOf(threadId, message, taken.get(message.key) ?? [], images, contact)).filter(Boolean).join("\n\n");
      if (contact || passed?.summary !== undefined || passed?.read?.length || messages.some((message) => bringsOutside(message, taken.get(message.key) ?? []))) deps.readOutside(threadId);
      // Security invariant: what was read in another line stays marked as that, which keeps it out of skills and memory.
      if (passed?.read?.length) deps.inheritRead(threadId, passed.read);
      const replyTo = repliedTo(threadId, conversation, messages.find((message) => message.replyTo !== undefined)?.replyTo);
      handing.set(threadId, { conversation, bot });
      try {
        await deps.send({ botId: bot, threadId, text: news ? deps.result(passed.by, bot, passed.text, passed.failed === true) : framed && text ? framed(text) : text, sendId, ...(passed && !news ? { app: { context: passedNote(passed), onlyTab: true as const } } : {}), ...(replyTo ? { replyTo } : {}), ...to.as });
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
