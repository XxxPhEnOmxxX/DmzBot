// A Telegram that answers in memory: it takes what the connection fetches and opens no port. What it does not know it
// refuses and notes, and `check` then fails the test, so no method is called that nobody decided on.
import type { SafeFetch } from "../../safe-fetch.ts";

/** Every method the connection may call. None of them changes the bot's account. */
const METHODS = [
  "getMe", "getWebhookInfo", "getUpdates", "sendMessage", "sendPhoto", "sendVoice", "sendAudio", "sendDocument", "sendChatAction",
  "getFile", "answerCallbackQuery", "editMessageReplyMarkup", "leaveChat",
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

/** The bot in a group, as Telegram tells it. */
export type FakeMember = { status: "left" | "kicked" | "member" | "administrator" } | { status: "restricted"; is_member: boolean; can_send_messages: boolean };
const isIn = (member: FakeMember) => (member.status === "restricted" ? member.is_member : member.status === "member" || member.status === "administrator");

/** `pollMs`: how long a read with nothing new waits, in place of the seconds it asks for. `readsAll`: the bot's privacy
 * mode is off, which is not how a bot begins. */
export function createFakeTelegram({ token, part = 64 * 1024, pollMs = 15, readsAll = false }: { token: string; part?: number; pollMs?: number; readsAll?: boolean }) {
  const calls: FakeCall[] = [], problems: string[] = [], failures: FakeFailure[] = [];
  const answers = new Map<string, Handler>(), files = new Map<string, Buffer>(), handed = new Map<string, number>();
  const news = { number: 1, waiting: [] as Record<string, unknown>[], arrived: () => {} };
  let messages = 0;
  const self = { id: Number(token.split(":")[0]), is_bot: true, first_name: "Caixa", username: "caixa_bot" }, someone = { id: 1, is_bot: false, first_name: "Someone" };
  const groups = new Map<number, { type: "group" | "supergroup"; member: FakeMember; movedTo?: number }>();
  /** Who does not take what the bot sends them: never opened the conversation with it, or blocked it. */
  const shut = new Map<number, "stranger" | "blocked">();
  const seconds = () => Math.floor(Date.now() / 1000), chatOf = (id: number) => ({ id, type: groups.get(id)!.type, title: `Group ${id}` });
  function tell(update: Record<string, unknown>): number {
    const number = news.number++;
    news.waiting.push({ update_id: number, ...update });
    news.arrived();
    return number;
  }
  function changes(id: number, member: FakeMember, from: object = someone): void {
    const was = groups.get(id)?.member ?? { status: "left" as const };
    groups.set(id, { type: "group", ...groups.get(id), member });
    const whole = (one: FakeMember) => ({ user: self, ...one });
    tell({ my_chat_member: { chat: chatOf(id), from, date: seconds(), old_chat_member: whole(was), new_chat_member: whole(member) } });
  }
  /** What a group the fake knows answers to the bot; null when it takes what comes. */
  function groupSays({ method, params }: FakeCall): FakeAnswer | null {
    const id = Number(params.chat_id), group = groups.get(id);
    if (!group) return null;
    if (group.movedTo !== undefined) return { code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: group.movedTo } };
    if (!isIn(group.member)) return { code: 403, description: `Forbidden: bot is not a member of the ${group.type} chat` };
    if (method === "leaveChat") { changes(id, { status: "left" }, self); return { result: true }; }
    return group.member.status === "restricted" && !group.member.can_send_messages ? { code: 400, description: "Bad Request: not enough rights to send text messages to the chat" } : null;
  }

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

  const usual = (call: FakeCall): FakeAnswer => {
    const { method, params } = call, there = groupSays(call);
    if (there) return there;
    const closed = method.startsWith("send") ? shut.get(Number(params.chat_id)) : undefined;
    if (closed) return { code: 403, description: closed === "stranger" ? "Forbidden: bot can't initiate conversation with a user" : "Forbidden: bot was blocked by the user" };
    if (method === "getFile") {
      const id = String(params.file_id), file = files.get(id);
      if (!file) return { code: 400, description: "Bad Request: invalid file_id" };
      return file.length > 20 * 1024 * 1024 ? { code: 400, description: "Bad Request: file is too big" } : { result: { file_id: id, file_size: file.length, file_path: id } };
    }
    if (method === "getMe") return { result: { ...self, can_read_all_group_messages: readsAll } };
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
    tell,
    /** Someone who never opened a conversation with the bot: nothing of it reaches them. */
    stranger(user: number): void { shut.set(user, "stranger"); },
    blocks(user: number): void {
      shut.set(user, "blocked");
      const by = { ...someone, id: user };
      tell({ my_chat_member: { chat: { id: user, type: "private" }, from: by, date: seconds(), old_chat_member: { user: self, status: "member" }, new_chat_member: { user: self, status: "kicked" } } });
    },
    /** Someone writes to the bot alone, which opens the conversation, or opens it again. */
    writes(user: number, text = "oi"): void {
      shut.delete(user);
      tell({ message: { message_id: ++messages + 1_000_000, date: seconds(), chat: { id: user, type: "private" }, from: { ...someone, id: user }, text } });
    },
    /** The bot becomes this in the group: put there, given a role, kept from writing, taken out. */
    puts(group: number, member: FakeMember, by?: object): void { changes(group, member, by); },
    /** Someone comes into a group the bot is in: the service message, and the change of what they are, which only an
     * administrator hears of. */
    enters(group: number, user: { id: number; is_bot?: boolean; first_name?: string }): void {
      const { member } = groups.get(group)!;
      if (!isIn(member)) return;
      tell({ message: { message_id: ++messages + 1_000_000, date: seconds(), chat: chatOf(group), from: user, new_chat_members: [user] } });
      if (member.status === "administrator") tell({ chat_member: { chat: chatOf(group), from: user, date: seconds(), old_chat_member: { user, status: "left" }, new_chat_member: { user, status: "member" } } });
    },
    /** Someone writes in a group. False when the bot does not get it: it is out, or its privacy mode keeps it from it. Of
     * "@bot" said in the middle of a talk the lists of that mode say nothing, so here it is kept too; the real one decides. */
    says(group: number, message: Record<string, unknown>): boolean {
      const { member } = groups.get(group)!, text = String(message.text ?? message.caption ?? ""), entities = (message.entities ?? message.caption_entities ?? []) as { type: string; offset: number; length: number }[];
      const command = entities.some(({ type, offset, length }) => type === "bot_command" && text.slice(offset, offset + length).endsWith(`@${self.username}`));
      const answers = (message.reply_to_message as { from?: { id?: number } } | undefined)?.from?.id === self.id;
      if (!isIn(member) || !(readsAll || member.status === "administrator" || command || answers)) return false;
      tell({ message: { date: seconds(), chat: chatOf(group), from: someone, ...message } });
      return true;
    },
    /** A group becomes a supergroup, under another id, and Telegram tells it on both sides. */
    becomes(group: number, to: number): void {
      const was = groups.get(group)!, from = { id: 1_087_968_824, is_bot: true, first_name: "Group", username: "GroupAnonymousBot" };
      groups.set(to, { type: "supergroup", member: was.member });
      groups.set(group, { ...was, movedTo: to });
      for (const [chat, more] of [[group, { migrate_to_chat_id: to }], [to, { migrate_from_chat_id: group }]] as const) tell({ message: { message_id: 1, date: seconds(), chat: chatOf(chat), from, sender_chat: chatOf(chat), ...more } });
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
