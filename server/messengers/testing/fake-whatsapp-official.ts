// The official WhatsApp service, in memory: it takes what the connection fetches and opens no port. What it does not know
// it refuses and notes, and `check` then fails the test, so nothing is asked of the service that nobody decided on. What
// it answers follows Meta's documents as read on 2026-12-28 and 29 (sources in the spec of 2026-12-27-98).
import { createHmac } from "node:crypto";

import type { SafeFetch } from "../../safe-fetch.ts";
import type { CallRequest } from "../driver.ts";

/** How the network fails: the name is not found, nobody listens, it is cut once the request arrived, it never answers,
 * what answers is not the service, or it sends the request elsewhere. */
export type FakeFailure = "no-name" | "refused" | "cut" | "silent" | "not-json" | "redirect";
export interface FakeCall { method: "GET" | "POST"; path: string; query: Record<string, string>; body: Record<string, unknown> | null }
/** An error as the service words it. */
export interface FakeError { status?: number; code: number }
export type FakeStatus = "CONNECTED" | "DISCONNECTED" | "PENDING" | "FLAGGED" | "RESTRICTED" | "RATE_LIMITED" | "BANNED";
interface FakeNumber { account: string; display: string; status: FakeStatus; pin: string; address: string | null }
/** What takes the calls of the service: the door of this server, in a test. */
export type FakeDoor = (url: string, call: CallRequest) => Promise<{ status: number; text: string }>;

const HOST = "https://graph.facebook.com", VERSION = "v27.0";
export const REGISTER_TRIES = 10;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** As a network error may come: with all that was sent inside. */
const broken = (url: URL, headers: Headers, code: string, syscall: string) =>
  new TypeError(`fetch failed ${url.href} ${headers.get("authorization")}`, { cause: Object.assign(new Error(`${syscall} ${code} ${url.href} ${headers.get("authorization")}`), { code, syscall }) });

export const signed = (key: string, body: Buffer): string => `sha256=${createHmac("sha256", key).update(body).digest("hex")}`;
export const callOf = (method: CallRequest["method"], { signature, query = {}, body = Buffer.alloc(0) }: { signature?: string; query?: Record<string, string>; body?: Buffer } = {}): CallRequest =>
  ({ method, header: (name) => (name.toLowerCase() === "x-hub-signature-256" ? signature : undefined), query: new URLSearchParams(query), body });

/** One app at the service, with its key, and the accounts and numbers its token reaches. `page`: how many of a list one
 * answer has. */
export function createFakeWhatsAppOfficial({ token, appSecret, page = 25 }: { token: string; appSecret: string; page?: number }) {
  const calls: FakeCall[] = [], problems: string[] = [], failures: FakeFailure[] = [];
  const accounts = new Map<string, { address: string | null; subscribed: boolean }>(), numbers = new Map<string, FakeNumber>(), tries = new Map<string, number>();
  const answers = new Map<string, FakeError[]>();
  let appAddress: string | null = null, valid = token, door: FakeDoor | null = null;

  const refuse = ({ status = 400, code }: FakeError) => json(status, { error: { message: `(#${code}) something with ${valid} in it`, type: "OAuthException", code, fbtrace_id: "Az8or2yhqkZfEZ" } });
  /** The service checks an address before it takes it. */
  async function answersThere(url: string, verify: unknown): Promise<boolean> {
    if (url.length > 200 || !door) return false;
    const got = await door(url, callOf("GET", { query: { "hub.mode": "subscribe", "hub.challenge": "1158201444", "hub.verify_token": String(verify) } }));
    return got.status === 200 && got.text === "1158201444";
  }

  async function answer({ method, path, query, body }: FakeCall): Promise<Response> {
    const planned = answers.get(`${method} ${path}`)?.shift();
    if (planned) return refuse(planned);
    const [id = "", edge] = path.split("/"), number = numbers.get(id), account = accounts.get(id);
    if (!number && !account) return refuse({ code: 100 });
    if (number && !edge && method === "GET") {
      const of = accounts.get(number.account)!, all: Record<string, unknown> = {
        display_phone_number: number.display, verified_name: "Acme", status: number.status,
        webhook_configuration: { ...(number.address ? { phone_number: number.address } : {}), ...(of.address ? { whatsapp_business_account: of.address } : {}), ...(appAddress ? { application: appAddress } : {}) },
      };
      return json(200, { ...Object.fromEntries((query.fields ?? "").split(",").filter((one) => one in all).map((one) => [one, all[one]])), id });
    }
    if (number && !edge && method === "POST") {
      const { override_callback_uri: url, verify_token: verify } = (body?.webhook_configuration ?? {}) as Record<string, unknown>;
      if (typeof url !== "string") return refuse({ code: 100 });
      if (url && !accounts.get(number.account)!.subscribed) return refuse({ code: 100 });
      if (url && !await answersThere(url, verify)) return refuse({ code: 2200 });
      number.address = url || null;
      return json(200, { success: true });
    }
    if (number && edge === "register" && method === "POST") {
      if (body?.messaging_product !== "whatsapp" || !/^\d{6}$/.test(String(body.pin))) return refuse({ code: 100 });
      const made = (tries.get(id) ?? 0) + 1;
      tries.set(id, made);
      if (made > REGISTER_TRIES) return refuse({ code: 133016 });
      if (body.pin !== number.pin) return refuse({ code: 133005 });
      number.status = "CONNECTED";
      return json(200, { success: true });
    }
    if (account && edge === "phone_numbers" && method === "GET") {
      const all = [...numbers].filter(([, one]) => one.account === id).map(([one]) => one), from = Number(query.after ?? 0), next = from + page;
      return json(200, { data: all.slice(from, next).map((one) => ({ id: one })), paging: { cursors: { after: String(next) }, ...(next < all.length ? { next: `${HOST}/somewhere?access_token=${valid}` } : {}) } });
    }
    if (account && edge === "subscribed_apps" && method === "POST") {
      // Without a body, the address of the account goes.
      account.subscribed = true;
      if (!body) account.address = null;
      return json(200, { success: true });
    }
    problems.push(`${method} ${edge ?? "the thing itself"} is not something the connection may ask for`);
    return refuse({ code: 100 });
  }

  const fetch: SafeFetch = async (input, init = {}) => {
    const url = new URL(String(input)), signal = init.signal ?? undefined, headers = new Headers(init.headers);
    signal?.throwIfAborted();
    if (url.origin !== HOST) { problems.push("something was fetched from elsewhere"); throw broken(url, headers, "ENOTFOUND", "getaddrinfo"); }
    if (init.maxRedirects !== 0) problems.push("a redirect would be followed");
    if (url.href.includes(valid)) problems.push("the token is in an address");
    const failure = failures.shift();
    if (failure === "no-name") throw broken(url, headers, "ENOTFOUND", "getaddrinfo");
    if (failure === "refused") throw broken(url, headers, "ECONNREFUSED", "connect");
    const [, version, path] = /^\/(v\d+\.\d+)\/(.+)$/.exec(url.pathname) ?? [], method = (init.method ?? "GET") as FakeCall["method"];
    if (version !== VERSION) problems.push(`the version asked for is ${version}`);
    const call: FakeCall = { method, path: path ?? "", query: Object.fromEntries(url.searchParams), body: typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null };
    calls.push(call);
    if (failure === "cut") throw broken(url, headers, "ECONNRESET", "read");
    if (failure === "silent") return new Promise((_, reject) => { signal?.addEventListener("abort", () => reject(signal.reason as Error), { once: true }); });
    if (failure === "not-json") return new Response("<html>It works</html>", { status: 200 });
    if (failure === "redirect") throw broken(url, headers, "ERR_TOO_MANY_REDIRECTS", "fetch");
    if (headers.get("authorization") !== `Bearer ${valid}`) return refuse({ status: 401, code: 190 });
    return answer(call);
  };

  return {
    fetch,
    calls: calls as readonly FakeCall[],
    /** What was asked that changes something there. */
    changes: () => calls.filter(({ method }) => method === "POST"),
    account(id: string, { address = null, subscribed = false }: { address?: string | null; subscribed?: boolean } = {}): void { accounts.set(id, { address, subscribed }); },
    number(id: string, more: Partial<FakeNumber> & { account: string }): void { numbers.set(id, { display: "+55 11 5555-0100", status: "CONNECTED", pin: "212834", address: null, ...more }); },
    numberOf: (id: string) => numbers.get(id)!,
    accountOf: (id: string) => accounts.get(id)!,
    becomes(id: string, status: FakeStatus): void { numbers.get(id)!.status = status; },
    /** The address the messages of the app go to when neither the number nor the account has its own. */
    app(address: string | null): void { appAddress = address; },
    /** The token is taken back, and nothing it asks for is given. */
    revoke(): void { valid = "revoked"; },
    /** What takes the calls. */
    serve(next: FakeDoor | null): void { door = next; },
    /** The next times this is asked it is refused so, one each. */
    refuses(what: string, ...next: FakeError[]): void { answers.set(what, [...(answers.get(what) ?? []), ...next]); },
    /** The next requests fail so, one each. */
    fail(...next: FakeFailure[]): void { failures.push(...next); },
    /** A call that brings `value`, signed with the key of the app. */
    call(value: unknown): CallRequest {
      const body = Buffer.from(JSON.stringify(value));
      return callOf("POST", { signature: signed(appSecret, body), body });
    },
    /** Call it after each test: throws when something was asked that should not be. */
    check(): void { if (problems.length) throw new Error(`The fake service refused: ${problems.join("; ")}`); },
  };
}
export type FakeWhatsAppOfficial = ReturnType<typeof createFakeWhatsAppOfficial>;
