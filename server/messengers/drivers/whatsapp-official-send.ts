// What leaves for WhatsApp by its official API: words, files and choices, at the pace the service takes. That it took a
// message is not that the message arrived: what became of it comes later, in a call.
import { unfit } from "../abilities.ts";
import type { ConnectionState, MessengerAbilities, MessengerConnection, OutMedia, Outgoing, RefusedSend, Sent } from "../driver.ts";
import { pause } from "./network.ts";
import { askLess, badToken, oneOf, punished, unregistered, WhatsAppCallError, type Answer, type Failed, type WhatsAppOfficialApi } from "./whatsapp-official-api.ts";
import { USER, type Settled } from "./whatsapp-official-news.ts";
import { BY_PHONE } from "./whatsapp-official-phones.ts";
import { asked, templateOf, type OfficialTemplate } from "./whatsapp-official-templates.ts";

const MB = 1_000_000;
export const WHATSAPP_OFFICIAL: MessengerAbilities = {
  starts: "template", replyWindowMs: 24 * 60 * 60_000, groups: "none", groupReads: "all", tellsNewcomers: false, choices: 10, choiceChars: 72, text: { max: 4096, style: "messenger" },
  media: { in: { image: 100 * MB, document: 100 * MB, audio: 100 * MB, voice: 100 * MB }, out: { image: 5 * MB, document: 100 * MB, audio: 16 * MB, voice: 16 * MB } }, soundAlone: true,
  signals: { read: true, typing: true }, extras: ["reactions"], needsPublicAddress: true, sameIdOnRetry: false, opensBy: "text-link", service: "whatsapp",
};

/** `channelMs`: between two messages of the number. `deliveredMs`: how long a message waits for the one before it to be
 * delivered. `noticeMs`: how long the service is given to say what became of a message whose answer was lost. */
export const SEND_TIMES = { channelMs: 1_000 / 80, deliveredMs: 5_000, noticeMs: 20_000, laterMs: 5_000 };
/** The service lets one person be written to once in six seconds, or forty-five times in a row on account of that. */
const PERSON_MS = 6_000, PERSON_MOST = 45, CROWDED_MOST_MS = 5 * 60_000;
const RETRY_MS = 1_000;
/** Longer than all that is kept of someone matters. */
const FORGET_MS = 10 * 60_000, PEOPLE = 1_000;

const CAPTION_MAX = 1_024;
const BUTTONS = 3, BUTTON_CHARS = 20, BUTTONS_TEXT = 1_024, ROW_CHARS = 24;
const IMAGES = /^image\/(?:jpeg|png|webp)$/, SOUNDS = /^audio\/(?:aac|amr|mpeg|mp4|ogg)$/, AS_PLAIN = /^text\/(?:csv|markdown)$/;

const crowded = oneOf(131056), limited = oneOf(131048, 131064), unpaid = oneOf(131042);
const REFUSALS: readonly [RefusedSend, (answer: Pick<Failed, "code">) => boolean][] = [
  ["window", oneOf(131047)], ["gone", oneOf(131026, 130403)], ["blocked-by-them", oneOf(131050)], ["payment", unpaid],
  ["held-back", (answer) => limited(answer) || punished(answer) || oneOf(131049, 130472)(answer)],
  ["template", oneOf(132000, 132001, 132005, 132007, 132012, 132015, 132016, 132018)], ["unsupported", oneOf(100, 131008, 131009, 131051, 131053)],
];
const refusalOf = (answer: Pick<Failed, "code">): RefusedSend | undefined => REFUSALS.find(([, is]) => is(answer))?.[0];
/** What a code says of the whole account, whichever message it came with. */
function accountOf(answer: Pick<Failed, "code">): ConnectionState | null {
  if (badToken(answer)) return { is: "refused", why: "credentials" };
  if (unregistered(answer)) return { is: "refused", why: "signed-out" };
  if (unpaid(answer)) return { is: "on", limited: { until: null, why: "payment" } };
  return limited(answer) || punished(answer) ? { is: "on", limited: { until: null } } : null;
}

const cutTo = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  return `${/[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head}…`;
};
/** Buttons where every choice fits in one, whole and unlike the others; or else a list, where what does not fit in the
 * title of its row is whole below it. */
function askedWith(text: string, choices: readonly string[], opens: string): object {
  if (choices.length <= BUTTONS && text.length <= BUTTONS_TEXT && new Set(choices).size === choices.length && choices.every((one) => one.length <= BUTTON_CHARS)) {
    return { type: "button", body: { text }, action: { buttons: choices.map((title, at) => ({ type: "reply", reply: { id: String(at), title } })) } };
  }
  const button = cutTo(opens, BUTTON_CHARS), rows = choices.map((one, at) => ({ id: String(at), title: cutTo(one, ROW_CHARS), ...(one.length > ROW_CHARS ? { description: one } : {}) }));
  return { type: "list", body: { text }, action: { button, sections: [{ title: button, rows }] } };
}

/** How a file goes: what the service does not show goes as a document, and what it may not take, as plain text. */
function fileAs({ kind, mime }: OutMedia): { type: "image" | "audio" | "document"; mime: string; voice: boolean } {
  const base = (/^[^;\s]*/.exec(mime)?.[0] ?? "").toLowerCase();
  const type = kind === "image" && IMAGES.test(base) ? "image" : (kind === "audio" || kind === "voice") && SOUNDS.test(base) ? "audio" : "document";
  return { type, mime: AS_PLAIN.test(base) ? "text/plain" : base, voice: type === "audio" && kind === "voice" && base === "audio/ogg" };
}

/** What is kept of who is written to. `ready`: when all that was written to them would be made up for, a message in
 * six seconds. `crowds`: how many times in a row the service said it was too much. */
interface Person { turn: Promise<void>; ready: number; crowds: number; heard?: string; at: number }
/** A message on its way. `told`: the service said something of it; `over`: that it arrived, or will not. */
interface Going { told: AbortController; over: AbortController; answered: boolean; last?: Settled }

export interface Sending extends Pick<MessengerConnection, "send" | "show">, Required<Pick<MessengerConnection, "templates">> {
  /** What the service says became of a message. */
  settled(one: Settled): void;
  /** Someone wrote: `message` is what a signal to them is about. */
  heard(conversation: string, message: string): void;
  /** Resolves once nothing asked for is under way. */
  ended(): Promise<void>;
}

/** `sends`: for the messages themselves, which outlive `stop` for a moment. `account`: what the service says of it all. */
export function createSending({ api, sends, phoneNumberId, accountId, stop, times, ...deps }: {
  api: WhatsAppOfficialApi; sends: WhatsAppOfficialApi; phoneNumberId: string; accountId: string; stop: AbortSignal; times: typeof SEND_TIMES;
  account(state: ConnectionState): void; notDelivered(id: string, why: RefusedSend): void;
  /** A message is about to go to a phone alone. */
  toPhone(id: string, address: string): void;
}): Sending {
  const under = new Set<Promise<unknown>>(), people = new Map<string, Person>(), going = new Map<string, Going>(), path = `${phoneNumberId}/messages`;
  let nextOfAll = 0, listed: readonly OfficialTemplate[] | null = null;
  const clock = () => Math.round(performance.now()), later = (afterMs = RETRY_MS): Sent => ({ is: "later", afterMs });

  function personOf(conversation: string): Person {
    const now = clock();
    if (people.size > PEOPLE) for (const [one, { at }] of people) if (at < now - FORGET_MS) people.delete(one);
    const person = people.get(conversation) ?? { turn: Promise.resolve(), ready: 0, crowds: 0, at: now };
    person.at = now;
    people.set(conversation, person);
    return person;
  }
  /** Zero, and it counts as written; or how long until the service takes one more to them. */
  function personFull(person: Person): number {
    const now = clock(), ready = Math.max(person.ready, now), wait = ready - now - (PERSON_MOST - 1) * PERSON_MS;
    if (wait > 0) return wait;
    person.ready = ready + PERSON_MS;
    return 0;
  }
  async function ofAll(): Promise<void> {
    const at = Math.max(performance.now(), nextOfAll);
    nextOfAll = at + times.channelMs;
    await pause(at - performance.now(), stop);
  }

  /** What an answer that is no message means. */
  function against(answer: Failed, person: Person): Sent {
    if (answer.code === "not-sent") return later();
    const account = accountOf(answer), why = refusalOf(answer);
    if (account) deps.account(account);
    if (why) return { is: "refused", why };
    if (account) return later(times.laterMs);
    if (crowded(answer)) return later(Math.min(PERSON_MS * 2 ** person.crowds++, CROWDED_MOST_MS));
    return askLess(answer) ? later(times.laterMs) : { is: "unknown" };
  }

  async function list(): Promise<Answer<readonly OfficialTemplate[]>> {
    const answer = await api.list<unknown>(`${accountId}/message_templates`, { fields: "name,language,category,status,parameter_format,components", limit: "100" });
    if (!answer.ok) return answer;
    return { ok: true, result: listed = answer.result.map(templateOf).filter((one) => one !== null) };
  }
  /** What asks for the template, or how the message ends without it. What was listed may be old: before it is said to be
   * of no use, the service is asked again. */
  async function templated({ name, language, values }: NonNullable<Outgoing["template"]>): Promise<{ template: object } | Sent> {
    const good = () => listed?.find((one) => one.name === name && one.language === language && one.usable === true);
    if (!good()) {
      const answer = await list(), account = answer.ok ? null : accountOf(answer);
      if (account) deps.account(account);
      if (!answer.ok) return later(times.laterMs);
    }
    const found = good(), template = found && asked(found, values);
    return template ? { template } : { is: "refused", why: "template" };
  }

  const wentWrong = ({ code }: Settled): RefusedSend => (code === undefined ? undefined : refusalOf({ code })) ?? "held-back";

  async function leave(message: Outgoing, person: Person, one: Going): Promise<Sent> {
    const { conversation, id, media, replyTo, choices, openChoices = "…" } = message, text = message.text?.trim() ? message.text : "";
    if (stop.aborted) return later();
    const template = message.template && await templated(message.template);
    if (template && "is" in template) return template;
    const full = personFull(person);
    if (full) return { is: "later", afterMs: full, paced: true };
    let what: object = { type: "text", text: { body: text, preview_url: false } };
    if (template) what = { type: "template", ...template };
    if (choices?.length) what = { type: "interactive", interactive: askedWith(text, choices, openChoices) };
    if (media) {
      const { type, mime, voice } = fileAs(media), up = await sends.upload(`${phoneNumberId}/media`, { ...media, mime }), given = up.ok ? up.result.id : undefined;
      // Until it goes in a message nobody has it, so a doubt here is none.
      if (typeof given !== "string") { const got = up.ok ? later() : against(up, person); return got.is === "unknown" ? later(times.laterMs) : got; }
      what = { type, [type]: { id: given, ...(text ? { caption: text } : {}), ...(type === "document" ? { filename: media.name } : {}), ...(voice ? { voice } : {}) } };
    }
    await ofAll();
    if (stop.aborted) return later();
    const phone = BY_PHONE.test(conversation);
    if (phone) deps.toPhone(id, conversation);

    const answer = await sends.call<{ messages?: { id?: unknown }[] }>("POST", path, {
      messaging_product: "whatsapp", recipient_type: "individual", ...(phone ? { to: conversation.slice(1) } : { recipient: conversation }), ...what,
      ...(replyTo === undefined ? {} : { context: { message_id: replyTo } }), biz_opaque_callback_data: id,
    });
    const given = answer.ok ? answer.result.messages?.[0]?.id : undefined;
    let sent: Sent = answer.ok ? (typeof given === "string" ? { is: "sent", id: given } : { is: "unknown" }) : against(answer, person);
    if (sent.is === "refused" && sent.why === "template") listed = null;
    if (sent.is === "unknown") {
      await pause(times.noticeMs, AbortSignal.any([stop, one.told.signal]));
      if (one.last) sent = { is: "sent", id: one.last.message };
    }
    // It may be told before the answer comes.
    if (sent.is === "sent" && one.last?.is === "failed") return { is: "refused", why: wentWrong(one.last) };
    if (sent.is === "sent") person.crowds = 0;
    return sent;
  }

  async function send(message: Outgoing): Promise<Sent> {
    if (stop.aborted) return later();
    const { conversation, id, media, choices, text } = message, wrong = unfit(message, WHATSAPP_OFFICIAL);
    if (wrong) return { is: "refused", why: wrong };
    if (!USER.test(conversation) && !BY_PHONE.test(conversation)) return { is: "refused", why: "gone" };
    if (message.template ? media || choices?.length || text : (!media && !text?.trim()) || (media && choices?.length)) return { is: "refused", why: "unsupported" };
    if (media && (text?.length ?? 0) > CAPTION_MAX) return { is: "refused", why: "too-large" };

    const person = personOf(conversation), before = person.turn, one: Going = { told: new AbortController(), over: new AbortController(), answered: false };
    let next!: () => void;
    person.turn = new Promise<void>((resolve) => { next = resolve; });
    await before;
    going.set(id, one);
    let sent: Sent | undefined;
    try { return sent = await leave(message, person, one); } finally {
      one.answered = true;
      // The service does not keep the order by itself.
      void (sent?.is === "sent" ? pause(times.deliveredMs, AbortSignal.any([stop, one.over.signal])) : Promise.resolve()).then(() => {
        if (going.get(id) === one) going.delete(id);
        next();
      });
    }
  }

  const tracked = async <T>(work: Promise<T>): Promise<T> => { under.add(work); try { return await work; } finally { under.delete(work); } };
  return {
    send: (message) => tracked(send(message)),
    async templates() {
      const answer = await list();
      if (answer.ok) return answer.result.map(({ named: _named, ...one }) => one);
      const account = accountOf(answer);
      if (account) deps.account(account);
      throw new WhatsAppCallError("templates", answer.code);
    },
    settled(told) {
      const account = told.is === "failed" && told.code !== undefined ? accountOf({ code: told.code }) : null;
      if (account) deps.account(account);
      if (told.id === undefined) return;
      const one = going.get(told.id);
      if (one) {
        // They come in any order: that it left says nothing once it is known how it ended.
        if (told.is !== "sent" || !one.last) one.last = told;
        one.told.abort();
        if (told.is !== "sent") one.over.abort();
      }
      if (told.is === "failed" && one?.answered !== false) deps.notDelivered(told.id, wentWrong(told));
    },
    heard(conversation, message) { personOf(conversation).heard = message; },
    async show(conversation, what) {
      const about = people.get(conversation)?.heard;
      if (about === undefined || stop.aborted) return;
      await tracked(api.call("POST", path, { messaging_product: "whatsapp", status: "read", message_id: about, ...(what === "typing" ? { typing_indicator: { type: "text" } } : {}) }));
    },
    async ended() { await Promise.allSettled(under); },
  };
}
