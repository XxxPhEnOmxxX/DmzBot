// The connection to Telegram: a bot of the company's own, made at @BotFather, that asks Telegram for its messages, so it
// needs no public address. It changes nothing of the bot: its name, commands, privacy and webhook are its owner's.
import type { SafeFetch } from "../../safe-fetch.ts";
import type { DriverContext, MessengerAbilities, MessengerConnection, MessengerDriver, RefusedBecause } from "../driver.ts";
import { createTelegramApi, type Answer } from "./telegram-api.ts";

const MB = 1024 * 1024;
const RETRY_MS = 1_000;
export const TELEGRAM: MessengerAbilities = {
  starts: "never", replyWindowMs: null, groups: "existing", groupReads: "by-role", choices: 10, text: { max: 4_096, style: "markdown" },
  media: { in: { image: 20 * MB, document: 20 * MB, audio: 20 * MB, voice: 20 * MB }, out: { image: 10 * MB, document: 50 * MB, audio: 50 * MB, voice: 50 * MB } },
  signals: { read: false, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: false, opensBy: "start-link",
};
const NAME = /^\w{1,64}$/;
const START = /^[A-Za-z0-9_-]{1,64}$/;

/** Telegram answers 404, not 401, to a token whose form it does not know. */
const unknownToken = (answer: Answer<unknown>): boolean => !answer.ok && (answer.code === 401 || answer.code === 404);

export function createTelegram({ fetch }: { fetch: SafeFetch }): MessengerDriver {
  /** The bots being read, by id: Telegram gives each message to one reader alone. */
  const reading = new Set<number>();

  async function open(context: DriverContext): Promise<MessengerConnection> {
    const { signal } = context;
    signal.throwIfAborted();
    context.state({ is: "connecting" });
    const token = context.secrets.read("token")?.toString("utf8") ?? "", stop = new AbortController();
    const api = createTelegramApi({ token: () => token, fetch, signal: AbortSignal.any([signal, stop.signal]) });
    const refuse = (why: RefusedBecause): never => { context.state({ is: "refused", why }); throw new Error(`Telegram refused the connection: ${why}`); };
    const ask = async <T>(method: string): Promise<T> => {
      const answer = await api.call<T>(method, {});
      signal.throwIfAborted();
      if (answer.ok) return answer.result;
      return unknownToken(answer) ? refuse("credentials") : Promise.reject(new Error(`Telegram did not do ${method}: ${answer.code}`));
    };

    const me = await ask<{ id?: unknown; username?: unknown } | null>("getMe"), id = me?.id, name = me?.username;
    if (!Number.isSafeInteger(id) || typeof name !== "string" || !NAME.test(name)) throw new Error("Telegram did not say which bot this is.");
    const bot = { id: id as number, username: name };
    if (reading.has(bot.id)) return refuse("in-use");
    reading.add(bot.id);
    const letGo = () => { reading.delete(bot.id); };
    try {
      // Security: the address of a webhook is another system's, so it is not repeated anywhere.
      if ((await ask<{ url?: unknown } | null>("getWebhookInfo"))?.url) refuse("in-use");
      context.address(bot.username);
    } catch (error) { letGo(); throw error; }

    const finish = () => { signal.removeEventListener("abort", finish); stop.abort(); letGo(); };
    signal.addEventListener("abort", finish);
    context.state({ is: "on" });
    return {
      async send() { return { is: "later", afterMs: RETRY_MS }; },
      async show() {},
      async media() { throw new Error("Not yet."); },
      async close() { finish(); },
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
