// What goes out by WhatsApp, on the server's side of the thread: when it may go, what the person sees before it, and the
// copy of it that is given again to a device that could not read it. whatsapp-qr-out.ts is the other side.
import { createHash } from "node:crypto";

import { unfit } from "../abilities.ts";
import type { DriverContext, MessengerAbilities, MessengerConnection, Outgoing, Sent } from "../driver.ts";
import { outgoingFile, type OutgoingFile } from "./whatsapp-qr-files.ts";
import type { LineOrder, LineSays } from "./whatsapp-qr-link.ts";
import { conversationOf, onDay, isGroupAddress } from "./whatsapp-qr-news.ts";
import { createPace, PACE, type PaceDeps, type PaceLimits } from "./whatsapp-qr-pace.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const COPY = "sent", COPY_KEPT_MS = 7 * DAY, WROTE = "wrote";
/** Nothing left: when it is worth another try. */
const FAILED_MS = 5000, LATER_MS = 60_000;
/** Our choice: one second for each 25 characters. */
const CHARACTER_MS = 40, TYPING_LEAST_MS = 1000, TYPING_MOST_MS = 12_000;
/** Shown again within this, it was there all along. */
const TYPING_LASTS_MS = 15_000;
/** The last messages of a conversation that are told as read. */
const UNREAD = 50;
const LONGEST_TIMER_MS = 2 ** 31 - 1;

type Limit = { until: number | null } | null;
type Said = Extract<LineSays, { say: "sent" | "limits" | "want" }>;
type How = Extract<LineSays, { say: "sent" }>["how"];
interface Going { message: Outgoing; file: OutgoingFile | undefined; done: Promise<How>; end(how: How): void }
interface Copy { id: string; conversation: string; value: string }

export interface SendingDeps {
  session: DriverContext["session"];
  /** The account of the channel, by the id it is known by. */
  account: string;
  notebook: PaceDeps["notebook"];
  settings: Readonly<Record<string, string>>;
  can: MessengerAbilities;
  order(one: LineOrder): void;
  /** WhatsApp lets the account start nothing, or does again. */
  limited(limit: Limit): void;
  mayResend: DriverContext["mayResend"];
}

/** What an admin set for the channel. `waitSeconds` is the least; the most is twice that. */
export function limitsOf(settings: Readonly<Record<string, string>>): PaceLimits {
  const of = (name: string, least: number) => { const value = settings[name]?.trim() ?? ""; return /^\d{1,6}$/.test(value) && Number(value) >= least ? Number(value) : undefined; };
  const wait = of("waitSeconds", 0);
  return { gapMs: wait === undefined ? PACE.gapMs : [wait * 1000, wait * 2000], perHour: of("perHour", 1) ?? PACE.perHour, newPerDay: of("newPerDay", 0) ?? PACE.newPerDay, warmDays: of("warmDays", 1) ?? PACE.warmDays };
}

const typingMs = (text: string): number => Math.min(TYPING_MOST_MS, Math.max(TYPING_LEAST_MS, text.length * CHARACTER_MS));

/** `speed`: only the tests have it type faster. */
export function createSending({ session, account, notebook, settings, can, order, limited, mayResend }: SendingDeps, speed = 1) {
  const waiting = new Map<string, Going>(), holds = new Map<string, number>();
  const unread = new Map<string, { to: string; ids: string[] }>(), typing = new Map<string, { from: number; last: number }>(), naps = new Set<() => void>();
  const pace = createPace({ notebook, limits: () => limitsOf(settings), knows: (conversation) => conversation.endsWith("@g.us") || session.read([`${WROTE}/${conversation}`]).size > 0 });
  let closed = false, told: Limit = pace.limit(), timer: NodeJS.Timeout | undefined;

  /** The same in every attempt of one message, and of the shape WhatsApp gives its own. */
  const idOf = (id: string) => `3EB0${createHash("sha256").update(`${account}/${id}`).digest("hex").slice(0, 18).toUpperCase()}`;
  /** Security: a phone alone may be somebody else's by the next day. */
  function addressOf(conversation: string): string | null {
    const [, whose, lid, phone, group] = /^(\d+)\/(?:(\d+)|phone\/(\d+)\/[\d-]+|(\d[\d-]*@g\.us))$/.exec(conversation) ?? [];
    if (whose !== account) return null;
    if (group) return group;
    if (lid) return `${lid}@lid`;
    return onDay(`${account}/phone/${phone}`, Date.now()) === conversation ? `${phone}@s.whatsapp.net` : null;
  }

  function watch(): void {
    const limit = pace.limit();
    if (limit?.until !== told?.until || (limit === null) !== (told === null)) limited(told = limit);
    clearTimeout(timer);
    if (closed || limit === null) return;
    timer = setTimeout(() => {
      // Nobody says when it ends, so it is asked.
      if (limit.until === null) order({ do: "limits" });
      watch();
    }, limit.until === null ? HOUR : Math.min(LONGEST_TIMER_MS, Math.max(0, limit.until - Date.now()))).unref();
  }
  watch();

  const nap = (ms: number) => new Promise<void>((done) => {
    const end = () => { clearTimeout(late); naps.delete(end); done(); }, late = setTimeout(end, ms);
    naps.add(end);
  });

  async function show(conversation: string, what: "read" | "typing"): Promise<void> {
    const to = addressOf(conversation), now = Date.now();
    if (closed || to === null) return;
    if (what === "read") {
      const one = unread.get(conversation);
      if (one) order({ do: "read", to: one.to, ids: one.ids });
      unread.delete(conversation);
      return;
    }
    const had = typing.get(conversation);
    typing.set(conversation, { from: had && now - had.last <= TYPING_LASTS_MS ? had.from : now, last: now });
    order({ do: "typing", to });
  }

  function held(conversation: string): Sent {
    const until = pace.limit()?.until ?? Date.now() + HOUR;
    holds.set(conversation, until);
    return { is: "later", afterMs: Math.max(1, until - Date.now()), paced: true };
  }
  function resultOf(how: How, id: string, conversation: string): Sent {
    if (how === "sent") return { is: "sent", id };
    if (how === "gone") return { is: "refused", why: "gone" };
    if (how === "refused") return { is: "refused", why: "unsupported" };
    if (how === "failed") return { is: "later", afterMs: FAILED_MS };
    if (how === "token") return { is: "later", afterMs: LATER_MS };
    return how === "unknown" ? { is: "unknown" } : held(conversation);
  }

  async function send(message: Outgoing): Promise<Sent> {
    const { conversation, text = "", media } = message, why = unfit(message, can);
    if (why) return { is: "refused", why };
    if (!media && !text) return { is: "refused", why: "unsupported" };
    if (closed) return { is: "later", afterMs: LATER_MS };
    const to = addressOf(conversation), id = idOf(message.id), under = waiting.get(id);
    if (to === null) return { is: "refused", why: "gone" };
    if (under) return resultOf(await under.done, id, conversation);
    // Tried before its date, it counts against the account as one more person sought out.
    const hold = (holds.get(conversation) ?? 0) - Date.now();
    if (hold > 0) return { is: "later", afterMs: hold, paced: true };
    if (!message.reply) {
      const may = pace.may(message);
      if (!may.go) return { is: "later", afterMs: may.afterMs, paced: true };
    } else if (!session.read([`${COPY}/${id}`]).size) {
      await show(conversation, "read");
      await show(conversation, "typing");
      const left = typingMs(text) / speed - (Date.now() - typing.get(conversation)!.from);
      if (left > 0) await nap(left);
      if (closed) return { is: "later", afterMs: LATER_MS };
    }
    typing.delete(conversation);
    let end!: (how: How) => void;
    const done = new Promise<How>((resolve) => { end = resolve; });
    const one: Going = { message, file: undefined, done, end };
    waiting.set(id, one);
    try { one.file = media && await outgoingFile(media); } catch { end("failed"); }
    if (closed) end("unknown");
    else if (!media || one.file) order({ do: "send", id, to, text, ...(one.file ? { file: one.file.file } : {}) });
    const how = await done;
    one.file?.close();
    waiting.delete(id);
    return resultOf(how, id, conversation);
  }

  return {
    send,
    show: show satisfies MessengerConnection["show"],
    /** A phone is about to be asked about (`createPace.seek`). */
    seek: () => (closed ? null : pace.seek()),
    /** What keeps the bot from starting now. */
    limit: (): Limit => told,

    /** Someone wrote. `to`: the address they wrote from. */
    heard(conversation: string, id: string, to: string): void {
      const one = unread.get(conversation), name = `${WROTE}/${conversation}`;
      // In a group a message is told as read by who wrote it, which is not kept.
      if (!isGroupAddress(to)) unread.set(conversation, { to, ids: [...one?.to === to ? one.ids : [], id].slice(-UNREAD) });
      holds.delete(conversation);
      if (!session.read([name]).size) session.commit({ write: [{ name, value: Buffer.from("1"), conversation }] });
    },

    said(what: Said): void {
      if (what.say === "want") {
        const file = waiting.get(what.id)?.file;
        void file?.next().then((part) => { if (waiting.get(what.id)?.file === file) order({ do: "part", id: what.id, part }); });
        return;
      }
      if (what.say === "sent") { waiting.get(what.id)?.end(what.how); return; }
      if (what.lock) pace.lock(what.lock.until ?? Date.now() + HOUR);
      if (what.cap) pace.cap(what.cap);
      watch();
    },

    /** Before it leaves. Throws when it is not under way. */
    keep(id: string, value: Buffer): void {
      const { message } = waiting.get(id)!, { conversation } = message;
      session.commit({ write: [{ name: `${COPY}/${id}`, value: Buffer.from(JSON.stringify({ id: message.id, conversation, value: value.toString("base64") } satisfies Copy)), conversation, until: Date.now() + COPY_KEPT_MS }] });
    },

    /** What went as `id`, for whoever has one of these addresses. Security: null for anyone it did not go to. */
    copy(id: string, who: readonly string[]): Buffer | null {
      const value = session.read([`${COPY}/${id}`]).get(`${COPY}/${id}`);
      if (!value) return null;
      const one = JSON.parse(value.toString()) as Copy, now = Date.now();
      const theirs = who.some((address) => { const of = isGroupAddress(address) ? `${account}/${address}` : conversationOf(account, address); return of !== null && onDay(of, now) === one.conversation; });
      return theirs && mayResend(one.id) ? Buffer.from(one.value, "base64") : null;
    },

    /** What was given to the thread and has no answer may have left. Call it once the thread is no more, or can do nothing. */
    close(): void {
      closed = true;
      clearTimeout(timer);
      for (const end of naps) end();
      for (const { end } of waiting.values()) end("unknown");
    },
  };
}
export type Sending = ReturnType<typeof createSending>;
