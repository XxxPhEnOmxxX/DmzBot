// The connection to Telegram: a bot of the company's own, made at @BotFather, that asks Telegram for its messages, so it
// needs no public address. It changes nothing of the bot: its name, commands, privacy and webhook are its owner's.
import type { SafeFetch } from "../../safe-fetch.ts";
import type { ConnectionState, DriverContext, MessengerAbilities, MessengerConnection, MessengerDriver, RefusedBecause } from "../driver.ts";
import { createTelegramApi, type Answer, type TelegramApi } from "./telegram-api.ts";
import { readUpdate, UPDATE_TYPES, type Bot } from "./telegram-updates.ts";

const MB = 1024 * 1024;
const RETRY_MS = 1_000;
export const TELEGRAM: MessengerAbilities = {
  starts: "never", replyWindowMs: null, groups: "existing", groupReads: "by-role", choices: 10, text: { max: 4_096, style: "markdown" },
  media: { in: { image: 20 * MB, document: 20 * MB, audio: 20 * MB, voice: 20 * MB }, out: { image: 10 * MB, document: 50 * MB, audio: 50 * MB, voice: 50 * MB } },
  signals: { read: false, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: false, opensBy: "start-link",
};
/** `readS`: how long Telegram holds a read with nothing new, in its own seconds. `busyMs`: how long another reader of the
 * same bot is taken for this server's own last read, not yet over there. */
const TIMES = { readS: 50, readMs: 65_000, laterMs: 5_000, busyMs: 60_000, busyRetryMs: 3_000, storeMs: 1_000 };
type Times = typeof TIMES;
const STORE_TRIES = 5;
/** Telegram draws another start for its numbers after a week with nothing new. A number kept from before that would
 * confirm, unread, every message below it. */
const POINT_MS = 6 * 24 * 60 * 60_000, CLOCK_MS = 60 * 60_000;
const NAME = /^\w{1,64}$/;
const START = /^[A-Za-z0-9_-]{1,64}$/;

/** Telegram answers 404, not 401, to a token whose form it does not know. */
const unknownToken = (answer: Answer<unknown>): boolean => !answer.ok && (answer.code === 401 || answer.code === 404);

/** Where to go on from: the bot, the first number not stored, and when that was written. */
const pointOf = (kept: string | null, bot: Bot, now: number): number | null => {
  const [, whose, next, at] = /^(\d+):(\d+):(\d+)$/.exec(kept ?? "") ?? [], age = now - Number(at);
  return Number(whose) === bot.id && age <= POINT_MS && age >= -CLOCK_MS && Number.isSafeInteger(Number(next)) ? Number(next) : null;
};

interface Reading { api: TelegramApi; bot: Bot; context: DriverContext; stop: AbortSignal; now(): number; times: Times }

/** Brings what comes, one at a time and in order, until it is stopped or cannot go on: then it says how it ended. */
async function read({ api, bot, context, stop, now, times }: Reading): Promise<ConnectionState | null> {
  const pause = (ms: number) => new Promise<void>((resolve) => {
    if (stop.aborted) return resolve();
    const done = () => { clearTimeout(timer); stop.removeEventListener("abort", done); resolve(); }, timer = setTimeout(done, ms);
    stop.addEventListener("abort", done);
  });
  /** False when it could not be stored, or this is over. */
  async function store(update: { update_id: number }): Promise<boolean> {
    const got = readUpdate(update, bot);
    if (got.is === "unreadable") console.warn(`channels: an update of Telegram could not be read (${context.channel.id}): ${got.type}`);
    for (let tries = 1; !stop.aborted; tries += 1) {
      try {
        if (got.is === "news") await context.receive(got.message);
        context.cursor.write(`${bot.id}:${update.update_id + 1}:${now()}`);
        return true;
      } catch { if (tries >= STORE_TRIES) return false; }
      await pause(times.storeMs * 2 ** (tries - 1));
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
        await pause(times.busyRetryMs);
      } else if (answer.code === 429) await pause(("retryAfterMs" in answer ? answer.retryAfterMs : undefined) ?? times.laterMs);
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

export function createTelegram({ fetch, now = Date.now, times: given }: { fetch: SafeFetch; now?: () => number; times?: Partial<Times> }): MessengerDriver {
  const times = { ...TIMES, ...given };
  /** The bots being read, by id: Telegram gives each message to one reader alone. */
  const reading = new Set<number>();

  async function open(context: DriverContext): Promise<MessengerConnection> {
    const { signal } = context;
    signal.throwIfAborted();
    context.state({ is: "connecting" });
    const token = context.secrets.read("token")?.toString("utf8") ?? "", stop = new AbortController();
    const api = createTelegramApi({ token: () => token, fetch, signal: stop.signal });
    const refuse = (why: RefusedBecause): never => { context.state({ is: "refused", why }); throw new Error(`Telegram refused the connection: ${why}`); };
    const ask = async <T>(method: string): Promise<T> => {
      const answer = await api.call<T>(method, {});
      signal.throwIfAborted();
      if (answer.ok) return answer.result;
      return unknownToken(answer) ? refuse("credentials") : Promise.reject(new Error(`Telegram did not do ${method}: ${answer.code}`));
    };

    let bot: Bot | undefined;
    const finish = () => { signal.removeEventListener("abort", finish); stop.abort(); if (bot) reading.delete(bot.id); bot = undefined; };
    signal.addEventListener("abort", finish);
    try {
      const me = await ask<{ id?: unknown; username?: unknown } | null>("getMe"), id = me?.id, username = me?.username;
      if (!Number.isSafeInteger(id) || typeof username !== "string" || !NAME.test(username)) throw new Error("Telegram did not say which bot this is.");
      if (reading.has(id as number)) refuse("in-use");
      reading.add(id as number);
      bot = { id: id as number, username };
      // Security: the address of a webhook is another system's, so it is not repeated anywhere.
      if ((await ask<{ url?: unknown } | null>("getWebhookInfo"))?.url) refuse("in-use");
      context.address(username);
    } catch (error) { finish(); throw error; }

    context.state({ is: "on" });
    const bringing = read({ api, bot, context, stop: stop.signal, now, times }).catch((): ConnectionState => ({ is: "down" })).then((end) => {
      if (!end || stop.signal.aborted) return;
      finish();
      context.state(end);
    });
    return {
      async send() { return { is: "later", afterMs: RETRY_MS }; },
      async show() {},
      async media() { throw new Error("Not yet."); },
      async close() { finish(); await bringing; },
    };
  }

  return {
    kind: "telegram", can: TELEGRAM, setup: [{ name: "token", secret: true }],
    /** Someone's id is the same for every bot. */
    identitySpace: () => "telegram",
    link: ({ address }, text) => (address !== undefined && NAME.test(address) && START.test(text) ? `https://t.me/${address}?start=${text}` : null),
    open,
  };
}
