// The connection to WhatsApp by its official API: a number of the company's own, which the service brings to this server
// by calling it. It has no line of its own: it is on while the service takes its credentials.
import { MESSENGER_KIND } from "../../../shared/messengers.ts";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { SafeFetch } from "../../safe-fetch.ts";
import type { ConnectionState, DriverContext, MediaSink, MessengerConnection, MessengerDriver, RefusedBecause } from "../driver.ts";
import { askLess, badToken, createWhatsAppOfficialApi, punished, unknownThing, unregistered, WhatsAppCallError, type Answer, type WhatsAppOfficialApi } from "./whatsapp-official-api.ts";
import { FILE, newsOf } from "./whatsapp-official-news.ts";
import { createByPhone } from "./whatsapp-official-phones.ts";
import { createSending, SEND_TIMES, WHATSAPP_OFFICIAL } from "./whatsapp-official-send.ts";

const HOUR = 60 * 60_000;
/** `checkMs`: how often the number is read again. `goodbyeMs`: how long a message on its way is waited for once this
 * closes: cut, nobody would know whether it arrived. */
const TIMES = { checkMs: HOUR, goodbyeMs: 3_000, ...SEND_TIMES };

const ID = /^\d{1,30}$/, KEY = /^[\x21-\x7e]{1,1000}$/, PIN = /^\d{6}$/, PHONE = /^\d{7,15}$/;
const SIGNATURE = /^sha256=[0-9a-f]{64}$/, CHALLENGE = /^[A-Za-z0-9_-]{1,128}$/;

/** As typed, without what a paste brings along. */
const typed = (value: Buffer | null | undefined): string => value?.toString("utf8").trim() ?? "";
/** In a time that says nothing of either. */
const same = (one: string, other: string): boolean => {
  const [a, b] = [one, other].map((text) => createHash("sha256").update(text).digest()) as [Buffer, Buffer];
  return timingSafeEqual(a, b);
};

const calls: NonNullable<MessengerDriver["calls"]> = {
  mayRead: ({ method, header }) => method === "GET" || SIGNATURE.test(header("x-hub-signature-256") ?? ""),
  proves({ method, header, query, body }, { secret, token }) {
    if (method === "GET") {
      const challenge = query.get("hub.challenge") ?? "", known = same(query.get("hub.verify_token") ?? "", token);
      return known && token && query.get("hub.mode") === "subscribe" && CHALLENGE.test(challenge) ? { is: "echo", text: challenge } : null;
    }
    const signature = header("x-hub-signature-256") ?? "";
    if (!SIGNATURE.test(signature)) return null;
    return same(signature, `sha256=${createHmac("sha256", typed(secret("appSecret"))).update(body).digest("hex")}`) ? { is: "proven" } : null;
  },
};

interface NumberNow { display_phone_number?: unknown; verified_name?: unknown; status?: unknown; webhook_configuration?: { phone_number?: unknown; whatsapp_business_account?: unknown; application?: unknown } }
/** Where the calls of a number go: by its own address, or else by the account's, or else by the app's. */
const placesOf = ({ webhook_configuration: at }: NumberNow) => {
  const [number, account, app] = [at?.phone_number, at?.whatsapp_business_account, at?.application].map((url) => (typeof url === "string" && url ? url : null));
  return { number: number ?? null, account: account ?? null, app: app ?? null };
};
/** Security: whose an address is stays here, for another system's is not to be told. */
const taken = (now: NumberNow, ours: NonNullable<DriverContext["call"]>["ours"]): boolean => {
  const { number, account, app } = placesOf(now);
  return (number !== null && ours(number) !== "this") || [account, app].some((url) => url !== null && ours(url) === null);
};
const LIMITED = ["RESTRICTED", "RATE_LIMITED"], OUT = ["DISCONNECTED", "PENDING"];
const stateOf = ({ status }: NumberNow): ConnectionState => (LIMITED.includes(String(status)) ? { is: "on", limited: { until: null } } : { is: "on" });
const readNumber = (api: WhatsAppOfficialApi, id: string) => api.call<NumberNow>("GET", id, { fields: "display_phone_number,verified_name,status,webhook_configuration" });
const verifiedName = ({ verified_name: name }: NumberNow): string => (typeof name === "string" ? name : "");
const point = (api: WhatsAppOfficialApi, id: string, url: string, token?: string) =>
  api.call("POST", id, { webhook_configuration: { override_callback_uri: url, ...(token === undefined ? {} : { verify_token: token }) } });

/** What the core needs so a channel that is gone lets go of the number. */
export type Leaving = Pick<DriverContext, "channel" | "secrets" | "call" | "signal">;

export function createWhatsAppOfficial({ fetch, ...given }: { fetch: SafeFetch; times?: Partial<typeof TIMES> }): MessengerDriver & { signOut(context: Leaving): Promise<boolean> } {
  const times = { ...TIMES, ...given.times };
  async function open(context: DriverContext): Promise<MessengerConnection> {
    const { signal, secrets, call } = context, { phoneNumberId = "", accountId = "" } = context.channel.settings;
    signal.throwIfAborted();
    if (!call) throw new Error("This server has no address for the service to call.");
    context.state({ is: "connecting" });
    const refuse = (why: RefusedBecause): never => { context.state({ is: "refused", why }); throw new Error(`The service refused the connection: ${why}`); };
    const token = typed(secrets.read("token"));
    if (![phoneNumberId, accountId].every((id) => ID.test(id)) || ![token, typed(secrets.read("appSecret"))].every((key) => KEY.test(key))) refuse("credentials");

    const stop = new AbortController(), cut = new AbortController();
    const [api, sends] = [stop, cut].map(({ signal: until }) => createWhatsAppOfficialApi({ token, fetch, signal: until })) as [WhatsAppOfficialApi, WhatsAppOfficialApi];
    let timer: NodeJS.Timeout | undefined;
    const finish = () => {
      if (stop.signal.aborted) return;
      signal.removeEventListener("abort", finish);
      clearTimeout(timer);
      stop.abort();
      setTimeout(() => { cut.abort(); }, times.goodbyeMs).unref();
    };
    signal.addEventListener("abort", finish);

    const took = <T>(method: string, answer: Answer<T>): T => {
      signal.throwIfAborted();
      if (answer.ok) return answer.result;
      if (badToken(answer)) refuse("credentials");
      if (punished(answer)) refuse("banned");
      if (unregistered(answer)) refuse("signed-out");
      throw new WhatsAppCallError(method, answer.code);
    };
    /** What is asked by an id someone typed: that there is no such thing is a mistake in it. */
    const found = <T>(method: string, answer: Answer<T>): T => (!answer.ok && unknownThing(answer) && !signal.aborted ? refuse("credentials") : took(method, answer));

    /** Security: a PIN tried again and again closes the number for three days, so it is used up before it is tried. */
    async function register(): Promise<void> {
      const pin = typed(secrets.read("pin"));
      if (pin) secrets.write("pin", Buffer.alloc(0));
      if (!PIN.test(pin)) refuse("signed-out");
      const answer = await api.call("POST", `${phoneNumberId}/register`, { messaging_product: "whatsapp", pin });
      // Here the code of a punished account is also that of a wrong PIN.
      if (!answer.ok && typeof answer.code === "number" && !badToken(answer) && !signal.aborted) refuse("signed-out");
      took("register", answer);
    }

    let last: ConnectionState;
    try {
      const now = found("number", await readNumber(api, phoneNumberId));
      if (!found("numbers", await api.list<{ id?: unknown }>(`${accountId}/phone_numbers`, { fields: "id" })).some(({ id }) => id === phoneNumberId)) refuse("credentials");
      if (now.status === "BANNED") refuse("banned");
      context.account(phoneNumberId);
      if (taken(now, call.ours)) refuse("in-use");
      if (OUT.includes(String(now.status))) await register();
      else if (typed(secrets.read("pin"))) secrets.write("pin", Buffer.alloc(0));
      const places = placesOf(now);
      // Asked without an address, this takes away the one the account has; and with one, the app is already there.
      if (places.account === null) took("subscribe", await api.call("POST", `${accountId}/subscribed_apps`));
      if (places.number !== call.url) took("point", await point(api, phoneNumberId, call.url, call.token));
      const phone = String(now.display_phone_number ?? "").replace(/\D/g, "");
      if (PHONE.test(phone)) context.address(phone);
      context.accountName(verifiedName(now));
      last = stateOf(now);
    } catch (error) { finish(); throw error; }
    context.state(last);

    const say = (next: ConnectionState) => {
      if (stop.signal.aborted || JSON.stringify(next) === JSON.stringify(last)) return;
      last = next;
      if (next.is !== "on") finish();
      context.state(next);
    };
    /** How the number is now: this is how a limit begins and ends. */
    async function check(): Promise<void> {
      const answer = await readNumber(api, phoneNumberId);
      if (stop.signal.aborted) return;
      if (!answer.ok) {
        if (askLess(answer)) return;
        return say(badToken(answer) || unknownThing(answer) ? { is: "refused", why: "credentials" } : unregistered(answer) ? { is: "refused", why: "signed-out" } : punished(answer) ? { is: "on", limited: { until: null } } : { is: "down" });
      }
      const now = answer.result;
      context.accountName(verifiedName(now));
      if (now.status === "BANNED") return say({ is: "refused", why: "banned" });
      if (taken(now, call!.ours)) return say({ is: "refused", why: "in-use" });
      if (OUT.includes(String(now.status))) return say({ is: "refused", why: "signed-out" });
      // Without its address the number would go on in silence, with nothing to tell that from nobody writing.
      if (placesOf(now).number !== call!.url && !(await point(api, phoneNumberId, call!.url, call!.token)).ok) return say({ is: "down" });
      say(stateOf(now));
    }
    let checking: Promise<void> = Promise.resolve();
    const later = () => {
      timer = setTimeout(() => { checking = check().catch(() => say({ is: "down" })).then(() => { if (!stop.signal.aborted) later(); }); }, times.checkMs);
      timer.unref();
    };
    later();

    const phones = createByPhone(context.session);
    const sending = createSending({ toPhone: phones.sent, api, sends, phoneNumberId, accountId, stop: stop.signal, times, account: say, notDelivered: (id, why) => context.notDelivered(id, why) });

    /** Stores what a call brought, one by one. What fails leaves the rest for when the service calls again: what is
     * already stored is known by its id. */
    async function bring(body: Buffer): Promise<void> {
      let said: unknown;
      try { said = JSON.parse(body.toString("utf8")); } catch { return console.warn(`channels: a call of the service could not be read (${context.channel.id})`); }
      const news = newsOf(said, phoneNumberId, Date.now()), { incoming, settled, unread } = news;
      if (unread.length) console.warn(`channels: the service brought what could not be taken in (${context.channel.id}): ${[...new Set(unread)].join(", ")}`);
      // First, for a message may be waiting for it. Said again when the call is repeated, it changes nothing.
      for (const one of settled) sending.settled(one);
      for (const { change, kept } of phones.known(news)) {
        stop.signal.throwIfAborted();
        await context.receive(change);
        kept();
      }
      for (const message of incoming) {
        stop.signal.throwIfAborted();
        await context.receive(message);
        if (message.is === "message") sending.heard(message.conversation.id, message.id);
      }
    }
    let bringing: Promise<void> = Promise.resolve();

    async function media(ref: string, to: MediaSink): Promise<void> {
      if (!FILE.test(ref)) throw new WhatsAppCallError("media", "bad-path", { final: true });
      for (let tries = 1; ; tries += 1) {
        const file = await api.call<{ url?: unknown }>("GET", ref, { phone_number_id: phoneNumberId });
        if (!file.ok) {
          if (badToken(file)) say({ is: "refused", why: "credentials" });
          throw new WhatsAppCallError("media", file.code, { final: unknownThing(file) });
        }
        try { return await api.download(file.result.url, to); } catch (error) {
          // An address is good for five minutes: the file itself may still be there, under another.
          if (!(error instanceof WhatsAppCallError) || error.code !== 404) throw error;
          if (tries === 2) throw new WhatsAppCallError("download", 404, { final: true });
        }
      }
    }

    return {
      send: sending.send,
      byPhone: (phone) => ({ id: phone, conversation: phone }),
      show: sending.show,
      templates: sending.templates,
      media,
      called(body) {
        const one = bringing.then(() => { stop.signal.throwIfAborted(); return bring(body); });
        bringing = one.catch(() => {});
        return one;
      },
      async close() { finish(); await Promise.all([checking, bringing, sending.ended()]); },
    };
  }

  return {
    kind: MESSENGER_KIND.whatsappOfficial, can: WHATSAPP_OFFICIAL, calls, open,
    setup: [{ name: "phoneNumberId", secret: false }, { name: "accountId", secret: false }, { name: "token", secret: true }, { name: "appSecret", secret: true }, { name: "pin", secret: true, optional: true }],
    /** Someone's id is the same for every number of an account. */
    identitySpace: ({ settings }) => `whatsapp-official/${settings.accountId ?? ""}`,
    link: ({ address }, text) => (address !== undefined && PHONE.test(address) ? `https://wa.me/${address}?${new URLSearchParams({ text })}` : null),
    /** Takes the number's calls away from this server, and leaves any address this channel did not put there. False when it
     * may still be there. */
    async signOut({ channel, secrets, call, signal }) {
      const id = channel.settings.phoneNumberId ?? "", token = typed(secrets.read("token"));
      if (!call || !ID.test(id) || !KEY.test(token)) return false;
      const api = createWhatsAppOfficialApi({ token, fetch, signal }), now = await readNumber(api, id);
      if (!now.ok) return false;
      const at = placesOf(now.result).number;
      return at === null || call.ours(at) !== "this" || (await point(api, id, "")).ok;
    },
  };
}
