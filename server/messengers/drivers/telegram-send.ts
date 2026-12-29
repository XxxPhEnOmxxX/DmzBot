// What leaves for Telegram: a message as plain text with its entities, a file part by part, at the pace Telegram takes.
import { serverLine } from "../../server-lines.ts";
import { unfit } from "../abilities.ts";
import { MediaTooLargeError, type MediaSink, type MessengerAbilities, type MessengerConnection, type OutMedia, type Outgoing, type Sent } from "../driver.ts";
import { pause } from "./network.ts";
import type { Reach } from "./telegram-reach.ts";
import { TelegramCallError, type Answer, type TelegramApi } from "./telegram-api.ts";
import { toTelegram } from "./telegram-text.ts";
import type { Bot, Tap } from "./telegram-updates.ts";

const MB = 1024 * 1024;
export const TELEGRAM: MessengerAbilities = {
  starts: "never", replyWindowMs: null, groups: "none", groupReads: "by-role", tellsNewcomers: false, choices: 10, text: { max: 4_096, style: "markdown" },
  media: { in: { image: 20 * MB, document: 20 * MB, audio: 20 * MB, voice: 20 * MB }, out: { image: 10 * MB, document: 50 * MB, audio: 50 * MB, voice: 50 * MB } },
  signals: { read: false, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: false, opensBy: "start-link",
};
const CAPTION_MAX = 1_024, TAP_MAX = 200;
const RETRY_MS = 1_000;
/** What Telegram plays as music; it takes any other sound only as a file. */
const MUSIC = /^audio\/(?:mpeg|mp3|mp4|m4a|x-m4a)\b/i;

/** Telegram answers 404, not 401, to a token whose form it does not know. */
export const unknownToken = (answer: Answer<unknown>): boolean => !answer.ok && (answer.code === 401 || answer.code === 404);

/** `groupMs`: the time in which a group takes `GROUP_MOST` messages. */
export interface SendTimes { conversationMs: number; channelMs: number; laterMs: number; groupMs?: number }
const GROUP_MOST = 20, GROUP_MS = 60_000;
/** Telegram takes about one message a second in a conversation and thirty in all; past that it refuses for a while. */
export const SEND_TIMES: SendTimes = { conversationMs: 1_000, channelMs: 1_000 / 30, laterMs: 5_000 };

export interface Sending extends Pick<MessengerConnection, "send" | "show" | "media">, Required<Pick<MessengerConnection, "leave">> {
  /** Lets a tapped button go, once what it chose is stored. Nothing waits for it, and nothing changes if it fails. */
  answer(tap: Tap): void;
  /** Resolves once nothing asked for is under way. */
  settled(): Promise<void>;
}

/** `sends`: for what is said to people, which outlives `stop` for a moment. `unknownToken`: Telegram no longer knows the token.
 * `moved`: a group written to goes on under another id. `reach`: who is not to be tried again; only people, never a group. */
export function createSending({ api, sends = api, bot, stop, times, reach, ...deps }: { api: TelegramApi; sends?: Pick<TelegramApi, "call">; bot: Bot; stop: AbortSignal; times: SendTimes; reach?: Reach; unknownToken(): void; moved(chat: number, to: number): Promise<void> }): Sending {
  const under = new Set<Promise<unknown>>(), turns = new Map<string, number>(), minutes = new Map<number, number[]>(), groupMs = times.groupMs ?? GROUP_MS;
  let nextOfAll = 0, hushed = 0;

  /** Waits for the conversation's turn, and only then for the channel's: who waits long holds up nobody else. */
  async function turn(conversation: string): Promise<void> {
    const at = Math.max(performance.now(), turns.get(conversation) ?? 0);
    turns.set(conversation, at + times.conversationMs);
    if (turns.size > 1_000) for (const [one, until] of turns) if (until <= performance.now()) turns.delete(one);
    await pause(at - performance.now(), stop);
    const all = Math.max(performance.now(), nextOfAll);
    nextOfAll = all + times.channelMs;
    await pause(all - performance.now(), stop);
  }

  const recently = (chat: number): number[] => (minutes.get(chat) ?? []).filter((at) => at > performance.now() - groupMs);
  /** Zero, and the place is taken; or how long until the group takes one more. Past its limit Telegram refuses for a while,
   * and an answer to someone would wait for that. */
  function groupFull(chat: number): number {
    const now = performance.now(), recent = recently(chat);
    if (recent.length >= GROUP_MOST) return Math.max(1, Math.ceil(recent[0]! + groupMs - now));
    for (const [one, times] of minutes) if (times.at(-1)! <= now - groupMs) minutes.delete(one);
    minutes.set(chat, [...recent, now]);
    return 0;
  }

  /** The chat, or null for a conversation of another bot. */
  const chatOf = (conversation: string): number | null => {
    const [, whose, chat] = /^(\d+):(-?\d+)$/.exec(conversation) ?? [];
    return Number(whose) === bot.id && Number.isSafeInteger(Number(chat)) ? Number(chat) : null;
  };
  const later = (afterMs = RETRY_MS): Sent => ({ is: "later", afterMs });
  /** What a message to them ends as, with nothing asked of Telegram; null when it may be tried. */
  function unreached(chat: number, conversation: string): Sent | null {
    try {
      const why = reach?.of(conversation);
      return why ? { is: "refused", why } : null;
    } catch { return later(); }
  }
  function lose(chat: number, conversation: string, why: "blocked-by-them" | "gone"): Sent {
    if (chat > 0) reach?.lost(conversation, why);
    return { is: "refused", why };
  }

  function methodOf({ kind, mime }: OutMedia, asFile: boolean): { method: string; field: string } {
    if (!asFile && kind === "image") return { method: "sendPhoto", field: "photo" };
    if (!asFile && kind === "voice") return { method: "sendVoice", field: "voice" };
    if (!asFile && kind === "audio" && MUSIC.test(mime)) return { method: "sendAudio", field: "audio" };
    return { method: "sendDocument", field: "document" };
  }

  async function send(message: Outgoing): Promise<Sent> {
    if (stop.aborted) return later();
    const { conversation, media, replyTo, choices } = message, wrong = unfit(message, TELEGRAM), chat = chatOf(conversation);
    if (wrong) return { is: "refused", why: wrong };
    if (chat === null) return { is: "refused", why: "gone" };
    const { text, entities } = message.text?.trim() ? toTelegram(message.text) : { text: "", entities: [] };
    if (!text && !media) return { is: "refused", why: "unsupported" };
    if (media && text.length > CAPTION_MAX) return { is: "refused", why: "too-large" };

    for (let formatted = entities.length > 0, asFile = false; ;) {
      const full = chat < 0 ? groupFull(chat) : 0;
      if (full) return { is: "later", afterMs: full, paced: true };
      await turn(conversation);
      if (stop.aborted) return later();
      // Asked at its turn: what was ahead of it may have just found out.
      const shut = unreached(chat, conversation);
      if (shut) return shut;
      const { method, field } = media ? methodOf(media, asFile) : { method: "sendMessage", field: "" };
      const answer = await sends.call<{ message_id?: unknown } | null>(method, {
        chat_id: chat,
        ...(media ? text && { caption: text, ...(formatted ? { caption_entities: entities } : {}) }
          // With a preview, Telegram would visit the addresses this server writes.
          : { text, ...(formatted ? { entities } : {}), link_preview_options: { is_disabled: true } }),
        ...(replyTo !== undefined && /^\d{1,15}$/.test(replyTo) ? { reply_parameters: { message_id: Number(replyTo), allow_sending_without_reply: true } } : {}),
        // Only its place: what a button may carry is shorter than a choice may be.
        ...(choices?.length ? { reply_markup: { inline_keyboard: choices.map((one, at) => [{ text: one, callback_data: String(at) }]) } } : {}),
      }, media ? { file: { ...media, field } } : {});

      if (answer.ok) {
        const id = answer.result?.message_id;
        return Number.isSafeInteger(id) ? { is: "sent", id: String(id) } : { is: "unknown" };
      }
      if (answer.code === "not-sent") return later();
      if (answer.code === "in-doubt" || answer.code >= 500) return { is: "unknown" };
      if ("movedTo" in answer && answer.movedTo !== undefined) { await deps.moved(chat, answer.movedTo); return later(); }
      if (answer.code === 429) {
        const wait = later("retryAfterMs" in answer ? answer.retryAfterMs : times.laterMs);
        // What the bot starts waits aside, so that an answer goes ahead of it.
        return message.reply ? wait : { ...wait, is: "later", paced: true };
      }
      if (unknownToken(answer)) { deps.unknownToken(); return later(); }
      if (answer.code === 403) return lose(chat, conversation, "blocked-by-them");
      const said = "wrong" in answer ? answer.wrong : undefined;
      if (said === "chat") return lose(chat, conversation, "gone");
      if (answer.code === 413 || said === "size") return { is: "refused", why: "too-large" };
      if (said === "formatting" && formatted) formatted = false;
      else if (method !== "sendDocument" && media && answer.code === 400) asFile = true;
      else return { is: "refused", why: "unsupported" };
    }
  }

  async function media(ref: string, to: MediaSink): Promise<void> {
    const max = TELEGRAM.media.in.document, answer = await api.call<{ file_path?: unknown; file_size?: unknown } | null>("getFile", { file_id: ref });
    if (!answer.ok) throw "wrong" in answer && answer.wrong === "size" ? new MediaTooLargeError(max) : new TelegramCallError("getFile", answer.code, { final: answer.code === 400 });
    const { file_path: path, file_size: bytes } = answer.result ?? {};
    if (typeof bytes === "number" && bytes > max) throw new MediaTooLargeError(max);
    if (typeof path !== "string") throw new TelegramCallError("getFile", "bad-path");
    await api.download(path, to);
  }

  async function leave(conversation: string): Promise<boolean> {
    const chat = chatOf(conversation);
    if (chat === null || chat >= 0 || stop.aborted) return false;
    const answer = await api.call("leaveChat", { chat_id: chat });
    if (answer.ok) return true;
    if (unknownToken(answer)) deps.unknownToken();
    // Out already, or there is no such group.
    return answer.code === 403 || ("wrong" in answer && answer.wrong === "chat");
  }

  const tracked = async <T>(work: Promise<T>): Promise<T> => { under.add(work); try { return await work; } finally { under.delete(work); } };
  return {
    send: (message) => tracked(send(message)),
    media: (ref, to) => tracked(media(ref, to)),
    leave: (conversation) => tracked(leave(conversation)),
    async show(conversation, what) {
      const chat = chatOf(conversation);
      if (what !== "typing" || chat === null || stop.aborted || performance.now() < hushed || unreached(chat, conversation)) return;
      // Telegram does not say whether a signal counts among what a group takes in a minute.
      if (chat < 0 && recently(chat).length >= GROUP_MOST) return;
      const answer = await api.call("sendChatAction", { chat_id: chat, action: "typing" });
      if (!answer.ok && answer.code === 429) hushed = performance.now() + ("retryAfterMs" in answer && answer.retryAfterMs ? answer.retryAfterMs : times.laterMs);
    },
    answer({ query, language, chosen }) {
      const said = chosen ? { text: chosen.text.slice(0, TAP_MAX) } : { text: serverLine(language, "server.messengers.buttonGone"), show_alert: true };
      void tracked(api.call("answerCallbackQuery", { callback_query_id: query, ...said }));
      // In a group the core may still say that whoever tapped cannot answer: the buttons stay for who can.
      if (chosen?.alone) void tracked(api.call("editMessageReplyMarkup", { chat_id: chosen.chat, message_id: chosen.message }));
    },
    async settled() { await Promise.allSettled(under); },
  };
}
