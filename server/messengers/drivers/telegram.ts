// The connection to Telegram: a bot of the company's own, made at @BotFather, that asks Telegram for its messages, so it
// needs no public address. It changes nothing of the bot: its name, commands, privacy and webhook are its owner's.
import { MESSENGER_KIND } from "../../../shared/messengers.ts";
import type { SafeFetch } from "../../safe-fetch.ts";
import type { ConnectionState, DriverContext, MessengerConnection, MessengerDriver, RefusedBecause } from "../driver.ts";
import { pause } from "./network.ts";
import { createTelegramApi, type Answer, type TelegramApi } from "./telegram-api.ts";
import { createReach, type Reach } from "./telegram-reach.ts";
import { createSending, SEND_TIMES, TELEGRAM, unknownToken } from "./telegram-send.ts";
import { movedNews, readUpdate, UPDATE_TYPES, type Bot, type Tap } from "./telegram-updates.ts";

/** `readS`: how long Telegram holds a read with nothing new, in its own seconds. `busyMs`: how long another reader of the
 * same bot is taken for this server's own last read, not yet over there. `goodbyeMs`: how long a message on its way is
 * waited for once this closes: cut, nobody would know whether it arrived, and it would be said twice. */
const TIMES = { readS: 50, readMs: 65_000, busyMs: 60_000, busyRetryMs: 3_000, storeMs: 1_000, goodbyeMs: 3_000, ...SEND_TIMES };
type Times = typeof TIMES;
const STORE_TRIES = 5;
/** Telegram draws another start for its numbers after a week with nothing new. A number kept from before that would
 * confirm, unread, every message below it. */
const POINT_MS = 6 * 24 * 60 * 60_000, CLOCK_MS = 60 * 60_000;
const NAME = /^\w{1,64}$/;
const START = /^[A-Za-z0-9_-]{1,64}$/;

/** Where to go on from: the bot, the first number not stored, and when that was written. */
const pointOf = (kept: string | null, bot: Bot, now: number): number | null => {
  const [, whose, next, at] = /^(\d+):(\d+):(\d+)$/.exec(kept ?? "") ?? [], age = now - Number(at);
  return Number(whose) === bot.id && age <= POINT_MS && age >= -CLOCK_MS && Number.isSafeInteger(Number(next)) ? Number(next) : null;
};

interface Reading { api: TelegramApi; bot: Bot; context: DriverContext; stop: AbortSignal; now(): number; times: Times; reach: Reach; tapped(tap: Tap): void }

/** Brings what comes, one at a time and in order, until it is stopped or cannot go on: then it says how it ended. */
async function read({ api, bot, context, stop, now, times, reach, tapped }: Reading): Promise<ConnectionState | null> {
  /** False when it could not be stored, or this is over. */
  async function store(update: { update_id: number }): Promise<boolean> {
    const got = readUpdate(update, bot);
    if (got.is === "unreadable") console.warn(`channels: an update of Telegram could not be read (${context.channel.id}): ${got.type}`);
    for (let tries = 1; !stop.aborted; tries += 1) {
      try {
        if (got.is === "news") for (const one of [got.message, ...got.besides ?? []]) {
          // Before the core has it: an answer to it may leave at once.
          if (one.is === "blocked") reach.lost(one.conversation.id, "blocked-by-them");
          else if (one.conversation.kind === "direct") reach.heard(one.conversation.id);
          await context.receive(one);
        }
        context.cursor.write(`${bot.id}:${update.update_id + 1}:${now()}`);
        if ("tap" in got && got.tap) tapped(got.tap);
        return true;
      } catch { if (tries >= STORE_TRIES) return false; }
      await pause(times.storeMs * 2 ** (tries - 1), stop);
    }
    return false;
  }

  let next = pointOf(context.cursor.read(), bot, now()), busySince: number | null = null;
  while (!stop.aborted) {
    // The number goes only in the read that confirms what was just stored: without one, Telegram begins at the oldest
    // not confirmed, whatever its number is.
    const answer: Answer<unknown> = await api.call("getUpdates", { timeout: times.readS, allowed_updates: UPDATE_TYPES, ...(next === null ? {} : { offset: next }) }, { timeoutMs: times.readMs });
    if (stop.aborted) break;
    if (!answer.ok) {
      if (unknownToken(answer)) return { is: "refused", why: "credentials" };
      if (answer.code === 409) {
        busySince ??= now();
        if (now() - busySince >= times.busyMs) return { is: "refused", why: "in-use" };
        await pause(times.busyRetryMs, stop);
      } else if (answer.code === 429) await pause(("retryAfterMs" in answer ? answer.retryAfterMs : undefined) ?? times.laterMs, stop);
      else return { is: "down" };
      continue;
    }
    [next, busySince] = [null, null];
    const all: { update_id: number }[] = Array.isArray(answer.result) ? answer.result.filter((one) => Number.isSafeInteger(one?.update_id)) : [];
    // Nothing here can be confirmed, so it would come again without end.
    if (!Array.isArray(answer.result) || (answer.result.length && !all.length)) return { is: "down" };
    for (const update of all.sort((a, b) => a.update_id - b.update_id)) {
      if (!await store(update)) return stop.aborted ? null : { is: "down" };
      next = update.update_id + 1;
    }
  }
  return null;
}

/** `groups`: takes part in those that exist. */
export function createTelegram({ fetch, now = Date.now, times: given, groups = true }: { fetch: SafeFetch; now?: () => number; times?: Partial<Times>; groups?: boolean }): MessengerDriver {
  const times = { ...TIMES, ...given };
  /** The bots being read, by id: Telegram gives each message to one reader alone. */
  const reading = new Set<number>();

  async function open(context: DriverContext): Promise<MessengerConnection> {
    const { signal } = context;
    signal.throwIfAborted();
    context.state({ is: "connecting" });
    const token = context.secrets.read("token")?.toString("utf8").trim() ?? "", stop = new AbortController(), cut = new AbortController();
    const [api, sends] = [stop, cut].map(({ signal: until }) => createTelegramApi({ token: () => token, fetch, signal: until })) as [TelegramApi, TelegramApi];
    const refuse = (why: RefusedBecause): never => { context.state({ is: "refused", why }); throw new Error(`Telegram refused the connection: ${why}`); };
    const ask = async <T>(method: string): Promise<T> => {
      const answer = await api.call<T>(method, {});
      signal.throwIfAborted();
      if (answer.ok) return answer.result;
      return unknownToken(answer) ? refuse("credentials") : Promise.reject(new Error(`Telegram did not do ${method}: ${answer.code}`));
    };

    let bot: Bot | undefined;
    const finish = () => {
      if (stop.signal.aborted) return;
      signal.removeEventListener("abort", finish);
      stop.abort();
      setTimeout(() => { cut.abort(); }, times.goodbyeMs).unref();
      if (bot) reading.delete(bot.id);
      bot = undefined;
    };
    signal.addEventListener("abort", finish);
    try {
      const me = await ask<{ id?: unknown; username?: unknown; can_read_all_group_messages?: unknown } | null>("getMe"), id = me?.id, username = me?.username;
      if (!Number.isSafeInteger(id) || typeof username !== "string" || !NAME.test(username)) throw new Error("Telegram did not say which bot this is.");
      if (reading.has(id as number)) refuse("in-use");
      reading.add(id as number);
      bot = { id: id as number, username, readsAll: me?.can_read_all_group_messages === true };
      // Security: the address of a webhook is another system's, so it is not repeated anywhere.
      if ((await ask<{ url?: unknown } | null>("getWebhookInfo"))?.url) refuse("in-use");
      context.address(username);
    } catch (error) { finish(); throw error; }

    context.state({ is: "on" });
    const ended = (end: ConnectionState) => {
      if (stop.signal.aborted) return;
      finish();
      context.state(end);
    };
    const self = bot, reach = createReach(context.session, () => { console.warn(`channels: that someone of Telegram is out of reach was not stored (${context.channel.id})`); });
    const sending = createSending({
      api, sends, bot, stop: stop.signal, times, reach, unknownToken: () => ended({ is: "refused", why: "credentials" }),
      // Not stored, it is told again by the next message to the old group, which waits meanwhile.
      async moved(chat, to) {
        const news = movedNews(self, { id: chat, type: "group" }, to, now());
        try { if (news) await context.receive(news); } catch { console.warn(`channels: that a group of Telegram has another id was not stored (${context.channel.id})`); }
      },
    });
    const bringing = read({ api, bot, context, stop: stop.signal, now, times, reach, tapped: sending.answer }).catch((): ConnectionState => ({ is: "down" })).then((end) => { if (end) ended(end); });
    return {
      send: sending.send, show: sending.show, media: sending.media, ...(groups ? { leave: sending.leave } : {}),
      async close() { finish(); await Promise.all([bringing, sending.settled()]); },
    };
  }

  return {
    kind: MESSENGER_KIND.telegram, can: groups ? { ...TELEGRAM, groups: "existing", tellsNewcomers: true } : TELEGRAM, setup: [{ name: "token", secret: true }],
    /** Someone's id is the same for every bot. */
    identitySpace: () => "telegram",
    link: ({ address }, text) => (address !== undefined && NAME.test(address) && START.test(text) ? `https://t.me/${address}?start=${text}` : null),
    open,
  };
}
