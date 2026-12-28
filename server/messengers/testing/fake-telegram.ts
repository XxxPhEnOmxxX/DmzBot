// A Telegram that answers in memory: it takes what the connection fetches and opens no port. What it does not know it
// refuses and notes, and `check` then fails the test, so no method is called that nobody decided on.
import type { SafeFetch } from "../../safe-fetch.ts";

/** Every method the connection may call. None of them changes the bot's account. */
const METHODS = [
  "getMe", "getWebhookInfo", "getUpdates", "sendMessage", "sendPhoto", "sendVoice", "sendAudio", "sendDocument", "sendChatAction",
  "getFile", "answerCallbackQuery", "editMessageReplyMarkup",
] as const;
export type TelegramMethod = (typeof METHODS)[number];

export interface FakeFile { field: string; name: string; mime: string; bytes: Buffer }
export interface FakeCall { method: string; params: Record<string, unknown>; file?: FakeFile }
/** What Telegram answers: `result`, or a refusal as it words them. */
export type FakeAnswer = { result: unknown } | { code: number; description: string; parameters?: Record<string, unknown> };
/** How the network fails: the name is not found, nobody listens, it is cut once the request arrived, it never answers,
 * what answers is not Telegram, or it sends the request elsewhere. */
export type FakeFailure = "no-name" | "refused" | "cut" | "silent" | "not-json" | "redirect";

type Handler = (call: FakeCall) => FakeAnswer | Promise<FakeAnswer>;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** As a network error really comes: with the address, and so the token, inside. */
const broken = (url: URL, code: string, syscall: string) =>
  new TypeError("fetch failed", { cause: Object.assign(new Error(`${syscall} ${code} ${url.href}`), { code, syscall, path: url.pathname }) });

/** `pollMs`: how long a read with nothing new waits, in place of the seconds it asks for. */
export function createFakeTelegram({ token, part = 64 * 1024, pollMs = 15 }: { token: string; part?: number; pollMs?: number }) {
  const calls: FakeCall[] = [], problems: string[] = [], failures: FakeFailure[] = [];
  const answers = new Map<string, Handler>(), files = new Map<string, Buffer>(), handed = new Map<string, number>();
  const news = { number: 1, waiting: [] as Record<string, unknown>[], arrived: () => {} };
  let messages = 0;

  /** As Telegram does: whatever is below `offset` is forgotten, read or not, and what is left comes from the oldest. */
  async function updates({ offset }: Record<string, unknown>, signal?: AbortSignal): Promise<FakeAnswer> {
    if (typeof offset === "number") news.waiting = news.waiting.filter((one) => (one.update_id as number) >= offset);
    if (!news.waiting.length) await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, pollMs), left = () => { clearTimeout(timer); reject(signal!.reason as Error); };
      news.arrived = () => { clearTimeout(timer); signal?.removeEventListener("abort", left); resolve(); };
      signal?.addEventListener("abort", left, { once: true });
    });
    return { result: news.waiting.slice(0, 100) };
  }

  const usual = ({ method, params }: FakeCall): FakeAnswer => {
    if (method === "getFile") {
      const id = String(params.file_id), file = files.get(id);
      if (!file) return { code: 400, description: "Bad Request: invalid file_id" };
      return file.length > 20 * 1024 * 1024 ? { code: 400, description: "Bad Request: file is too big" } : { result: { file_id: id, file_size: file.length, file_path: id } };
    }
    if (method === "getMe") return { result: { id: Number(token.split(":")[0]), is_bot: true, username: "caixa_bot" } };
    if (method === "getWebhookInfo") return { result: { url: "" } };
    if (method === "getUpdates") return { result: [] };
    return { result: /^send(?!ChatAction)/.test(method) ? { message_id: (messages += 1) } : true };
  };

  const stopped = (signal?: AbortSignal) => new Promise<never>((_, reject) => { signal?.addEventListener("abort", () => reject(signal.reason as Error), { once: true }); });

  /** The whole body, read as it comes and held to the size it was said to have. */
  async function bodyOf(init: Parameters<SafeFetch>[1] & object): Promise<{ params: Record<string, unknown>; file?: FakeFile }> {
    if (!init.stream) return { params: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown> };
    const parts: Uint8Array[] = [];
    for await (const one of init.stream.read()) { init.signal?.throwIfAborted(); parts.push(one); }
    const whole = Buffer.concat(parts);
    if (whole.length !== init.stream.bytes) problems.push(`a body of ${init.stream.bytes} bytes had ${whole.length}`);
    const params: Record<string, unknown> = {};
    let file: FakeFile | undefined;
    for (const [field, value] of await new Response(whole, { headers: init.headers }).formData()) {
      if (typeof value === "string") params[field] = value;
      else file = { field, name: value.name, mime: value.type, bytes: Buffer.from(await value.arrayBuffer()) };
    }
    return { params, ...(file ? { file } : {}) };
  }

  const fetch: SafeFetch = async (input, init = {}) => {
    const url = new URL(String(input)), signal = init.signal ?? undefined;
    signal?.throwIfAborted();
    if (url.origin !== "https://api.telegram.org") { problems.push("something was fetched from elsewhere"); throw broken(url, "ENOTFOUND", "getaddrinfo"); }
    if (init.maxRedirects !== 0) problems.push("a redirect would be followed");
    const failure = failures.shift();
    if (failure === "no-name") throw broken(url, "ENOTFOUND", "getaddrinfo");
    if (failure === "refused") throw broken(url, "ECONNREFUSED", "connect");

    const [, file, given, rest] = /^\/(file\/)?bot([^/]+)\/(.+)$/.exec(url.pathname) ?? [];
    if (given !== token) return json(401, { ok: false, error_code: 401, description: "Unauthorized" });
    const taken = file ? undefined : await bodyOf(init);
    if (failure === "cut") throw broken(url, "ECONNRESET", "read");
    if (failure === "silent") return new Promise((_, reject) => { signal?.addEventListener("abort", () => reject(signal.reason as Error), { once: true }); });
    if (failure === "not-json") return new Response("<html>It works</html>", { status: 200 });
    if (failure === "redirect") throw broken(url, "ERR_TOO_MANY_REDIRECTS", "fetch");
    if (!taken) {
      const kept = files.get(decodeURIComponent(rest!));
      if (!kept) return json(404, { ok: false, error_code: 404, description: "Not Found" });
      let at = 0;
      return new Response(new ReadableStream<Uint8Array>({
        pull(out) {
          if (signal?.aborted) return out.error(signal.reason);
          if (at >= kept.length) return out.close();
          const piece = kept.subarray(at, at += part), path = decodeURIComponent(rest!);
          handed.set(path, (handed.get(path) ?? 0) + piece.length);
          out.enqueue(new Uint8Array(piece));
        },
      }, { highWaterMark: 0 }));
    }
    const call: FakeCall = { method: rest!, ...taken };
    calls.push(call);
    if (!(METHODS as readonly string[]).includes(call.method)) {
      problems.push(`${call.method} is not a method the connection may call`);
      return json(404, { ok: false, error_code: 404, description: "Not Found" });
    }
    const own = answers.get(call.method);
    const answer = own ? await Promise.race([own(call), stopped(signal)]) : call.method === "getUpdates" ? await updates(call.params, signal) : usual(call);
    return "result" in answer ? json(200, { ok: true, result: answer.result })
      : json(answer.code, { ok: false, error_code: answer.code, description: answer.description, ...(answer.parameters ? { parameters: answer.parameters } : {}) });
  };

  return {
    fetch,
    calls: calls as readonly FakeCall[],
    /** What this method answers from now on. */
    on(method: TelegramMethod, answer: Handler): void { answers.set(method, answer); },
    /** Back to what this method answers by itself. */
    usual(method: TelegramMethod): void { answers.delete(method); },
    /** Something happens at Telegram. Says the number of the update. */
    tell(update: Record<string, unknown>): number {
      const number = news.number++;
      news.waiting.push({ update_id: number, ...update });
      news.arrived();
      return number;
    },
    /** The numbers go on from here, as Telegram draws another start after a week with nothing. */
    numberFrom(next: number): void { news.number = next; },
    /** What nobody has confirmed. */
    waiting: (): number => news.waiting.length,
    /** The next requests fail so, one each. */
    fail(...next: FakeFailure[]): void { failures.push(...next); },
    /** A file to be downloaded by this path, which is its id too. */
    keep(path: string, bytes: Buffer): void { files.set(path, bytes); },
    handedOver: (path: string): number => handed.get(path) ?? 0,
    /** Call it after each test: throws when something was asked that should not be. */
    check(): void { if (problems.length) throw new Error(`The fake Telegram refused: ${problems.join("; ")}`); },
  };
}
export type FakeTelegram = ReturnType<typeof createFakeTelegram>;
