import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSafeFetch, type SafeFetch } from "../../safe-fetch.ts";
import { createFakeTelegram, type FakeTelegram } from "../testing/fake-telegram.ts";
import { mediaSink, MediaTooLargeError, type OutMedia } from "../driver.ts";
import { createTelegramApi, TelegramCallError } from "./telegram-api.ts";

const TOKEN = [String(123456789), "A".repeat(20) + "b_c-D9".repeat(2) + "xyz"].join(":");
const servers: Server[] = [];
let fake: FakeTelegram, closing: AbortController;
beforeEach(() => { fake = createFakeTelegram({ token: TOKEN, part: 10 }); closing = new AbortController(); });
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

const api = (fetch: SafeFetch = fake.fetch, token = TOKEN) => createTelegramApi({ token: () => token, fetch, signal: closing.signal });
/** The server's own client, with a listener here in place of Telegram: its network errors are real ones. */
async function real(answer: RequestListener | null): Promise<SafeFetch> {
  const server = createServer(answer ?? (() => {}));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  if (answer) servers.push(server); else await new Promise((resolve) => server.close(resolve));
  const fetch = createSafeFetch({ resolve: async (host) => (host === "tg.test" ? [{ address: "127.0.0.1", family: 4 }] : []), isBlocked: (address) => address !== "127.0.0.1" });
  return (input, init) => fetch(String(input).replace("https://api.telegram.org", `http://tg.test:${port}`), init);
}
const thrown = async (work: Promise<unknown>): Promise<unknown> => work.then(() => { throw new Error("it did not throw"); }, (error: unknown) => error);
function sound(parts: readonly string[], more: Partial<OutMedia> = {}) {
  const told = { read: 0 };
  const media: OutMedia = {
    kind: "voice", name: "nota.ogg", mime: "audio/ogg", bytes: Buffer.byteLength(parts.join("")),
    async *read() { for (const one of parts) { told.read += 1; yield Buffer.from(one); } }, ...more,
  };
  return { media, told };
}
const collect = () => { const got: Buffer[] = []; return { got, write: async (part: Uint8Array) => void got.push(Buffer.from(part)) }; };

describe("a call", () => {
  it("answers with the result, and carries what was asked", async () => {
    expect(await api().call("sendMessage", { chat_id: 5, text: "Olá", entities: [{ type: "bold", offset: 0, length: 3 }] })).toEqual({ ok: true, result: { message_id: 1 } });
    expect(fake.calls).toEqual([{ method: "sendMessage", params: { chat_id: 5, text: "Olá", entities: [{ type: "bold", offset: 0, length: 3 }] } }]);
    fake.check();
  });

  it("says why it was refused, without what Telegram wrote", async () => {
    const refusals: [number, string, Record<string, unknown> | undefined, object][] = [
      [429, "Too Many Requests: retry after 7", { retry_after: 7 }, { code: 429, retryAfterMs: 7_000 }],
      [429, "Too Many Requests", { retry_after: "soon" }, { code: 429 }],
      [429, "Too Many Requests", { retry_after: -1 }, { code: 429 }],
      [403, "Forbidden: bot was blocked by the user", undefined, { code: 403 }],
      [400, "Bad Request: chat not found", undefined, { code: 400, wrong: "chat" }],
      [400, "Bad Request: can't parse entities: unsupported start tag", undefined, { code: 400, wrong: "formatting" }],
      [400, "Bad Request: ENTITY_BOUNDS_INVALID", undefined, { code: 400, wrong: "formatting" }],
      [400, "Bad Request: file is too big", undefined, { code: 400, wrong: "size" }],
      [400, "Bad Request: VOICE_MESSAGES_FORBIDDEN", undefined, { code: 400 }],
      [500, "Internal Server Error: chat not found", undefined, { code: 500 }],
    ];
    for (const [code, description, parameters, expected] of refusals) {
      fake.on("sendMessage", () => ({ code, description, parameters }));
      expect(await api().call("sendMessage", { chat_id: 5, text: "x" }), description).toEqual({ ok: false, ...expected });
    }
  });

  it("tells what never left from what may have arrived", async () => {
    const said = async (fetch: SafeFetch, timeoutMs = 5_000) => (await api(fetch).call("sendMessage", { chat_id: 5, text: "x" }, { timeoutMs }) as { code: unknown }).code;
    fake.fail("no-name", "refused", "cut", "silent", "not-json", "redirect");
    for (const code of ["not-sent", "not-sent", "in-doubt", "in-doubt", "in-doubt", "in-doubt"]) expect(await said(fake.fetch, 50)).toBe(code);

    expect(await said(await real(null)), "nobody listens").toBe("not-sent");
    const closed = createSafeFetch({ resolve: async () => [{ address: "127.0.0.1", family: 4 }], isBlocked: () => true });
    expect(await said(closed), "the address is closed to this server").toBe("not-sent");
    expect(await said(await real((req) => { req.on("data", () => req.socket.destroy()); })), "cut once it arrived").toBe("in-doubt");
    expect(await said(await real((_req, res) => { res.writeHead(200, { "content-length": "100" }); res.write('{"ok":true'); setTimeout(() => res.destroy(), 20); })), "cut in the answer").toBe("in-doubt");
    expect(await said(await real(() => {}), 80), "past its time").toBe("in-doubt");
    expect(await said(await real((_req, res) => { res.writeHead(200); res.write("{"); }), 80), "past its time in the answer").toBe("in-doubt");
    expect(await said(await real((_req, res) => res.end("<html>"))), "not Telegram").toBe("in-doubt");
    expect(await said(await real((_req, res) => { res.writeHead(502); res.end("<html>"); })), "a gateway's own page").toBe(502);
    expect(await said(await real((_req, res) => { res.writeHead(413); res.end("<html>"); })), "too large").toBe(413);
  });

  it("follows no redirect", async () => {
    const seen: string[] = [];
    const fetch = await real((req, res) => { seen.push(req.url!); res.writeHead(307, { location: "/elsewhere" }); res.end(); });
    expect(await api(fetch).call("getMe", {})).toEqual({ ok: false, code: "in-doubt" });
    expect(await api(fetch).call("sendVoice", { chat_id: 5 }, { file: { ...sound(["a"]).media, field: "voice" } })).toEqual({ ok: false, code: "in-doubt" });
    expect(seen).toEqual([`/bot${TOKEN}/getMe`, `/bot${TOKEN}/sendVoice`]);
  });

  it("gives up on an answer that has no end", async () => {
    const fetch = await real((_req, res) => { res.writeHead(200); const more = () => { while (!res.destroyed && res.write(Buffer.alloc(1024 * 1024, 32)));  }; res.on("drain", more); more(); });
    expect(await api(fetch).call("getUpdates", {}, { timeoutMs: 20_000 })).toEqual({ ok: false, code: "in-doubt" });
  });

  it("stops when the channel closes, and calls nothing after", async () => {
    fake.fail("silent");
    const under = api().call("getUpdates", { timeout: 50 }, { timeoutMs: 60_000 });
    setTimeout(() => closing.abort(), 20);
    expect(await under).toEqual({ ok: false, code: "in-doubt" });
    const before = fake.calls.length;
    expect(await api().call("sendMessage", { chat_id: 5, text: "x" })).toEqual({ ok: false, code: "not-sent" });
    expect(fake.calls).toHaveLength(before);
  });

  it("takes a token that is not one as refused, without calling anyone", async () => {
    for (const token of ["", "abc", "1:../../x", "1:a/b", "1:a?b", "1:a#b", "1:a b", `${TOKEN}\n`]) {
      expect(await api(() => { throw new Error("it was called"); }, token).call("getMe", {}), JSON.stringify(token)).toEqual({ ok: false, code: 401 });
    }
  });
});

describe("a file on its way out", () => {
  it("goes with the other fields, its name and type unable to forge one", async () => {
    const { media } = sound(["aaa", "bbb"], { name: 'x"\r\nname="chat_id".ogg', mime: "audio/ogg; codecs=opus\r\nx: y" });
    expect(await api().call("sendVoice", { chat_id: 5, caption: "Olá 👋", caption_entities: [{ type: "bold", offset: 0, length: 3 }], reply_parameters: undefined }, { file: { ...media, field: "voice" } })).toMatchObject({ ok: true });
    const [{ params, file }] = fake.calls as [(typeof fake.calls)[number]];
    expect(params).toEqual({ chat_id: "5", caption: "Olá 👋", caption_entities: '[{"type":"bold","offset":0,"length":3}]' });
    expect(file).toMatchObject({ field: "voice", mime: "audio/ogg" });
    expect(file!.bytes.toString()).toBe("aaabbb");
    fake.check();
  });

  it("is read part by part, as the other side takes it", async () => {
    const { media, told } = sound(Array.from({ length: 20 }, () => "x".repeat(1000)));
    const seen: number[] = [];
    const fetch: SafeFetch = async (_url, init) => {
      expect(told.read).toBe(0);
      let bytes = 0;
      for await (const part of init!.stream!.read()) { bytes += part.length; seen.push(told.read); }
      expect(bytes).toBe(init!.stream!.bytes);
      return new Response('{"ok":true,"result":1}');
    };
    expect(await api(fetch).call("sendVoice", {}, { file: { ...media, field: "voice" } })).toEqual({ ok: true, result: 1 });
    expect(seen.slice(0, 4)).toEqual([0, 1, 2, 3]);
  });

  it("arrives whole through the server's own client, and one that is not the size it said is in doubt", async () => {
    let body = "";
    const fetch = await real((req, res) => { body = ""; req.on("data", (part: Buffer) => { body += part; }); req.on("end", () => res.end('{"ok":true,"result":{"message_id":9}}')); });
    expect(await api(fetch).call("sendVoice", { chat_id: 5 }, { file: { ...sound(["aaa", "bbb"]).media, field: "voice" } })).toEqual({ ok: true, result: { message_id: 9 } });
    expect(body).toContain("aaabbb");
    for (const bytes of [5, 7]) expect(await api(fetch).call("sendVoice", { chat_id: 5 }, { file: { ...sound(["aaa", "bbb"], { bytes }).media, field: "voice" } })).toEqual({ ok: false, code: "in-doubt" });
  });
});

describe("a file on its way in", () => {
  it("is written part by part", async () => {
    fake.keep("voice/file 1.oga", Buffer.from("0123456789abcdefghijk"));
    const to = collect();
    await api().download("voice/file 1.oga", to);
    expect(to.got.map(String)).toEqual(["0123456789", "abcdefghij", "k"]);
  });

  it("stops at the first byte past the limit, with the error of who writes", async () => {
    fake.keep("photos/big.jpg", Buffer.alloc(1_000, 7));
    const { got, write } = collect();
    expect(await thrown(api().download("photos/big.jpg", mediaSink(25, write)))).toEqual(new MediaTooLargeError(25));
    expect(Buffer.concat(got)).toHaveLength(20);
  });

  it("is only of Telegram, whatever the path says", async () => {
    const paths = ["", "..", "../getMe", "a/../../x", "a/./b", "//evil.test/x", "https://evil.test/x", "/etc/passwd", "a//b", "a\\..\\b"];
    for (const path of paths) {
      expect(await thrown(api(() => { throw new Error("it was called"); }).download(path, collect())), path).toMatchObject({ name: "TelegramCallError", method: "download", code: "bad-path" });
    }
    const asked: string[] = [];
    await api(async (url) => { asked.push(String(url)); return new Response("x"); }).download("a?b/c#d%2e", collect());
    expect(asked).toEqual([`https://api.telegram.org/file/bot${TOKEN}/a%3Fb/c%23d%252e`]);
  });

  it("says what failed by method and code", async () => {
    expect(await thrown(api().download("voice/none.oga", collect()))).toMatchObject({ method: "download", code: 404 });
    fake.keep("a", Buffer.from("x"));
    fake.fail("no-name", "redirect");
    for (const code of ["not-sent", "in-doubt"]) expect(await thrown(api().download("a", collect()))).toMatchObject({ code });
    const cut = await real((_req, res) => { res.writeHead(200, { "content-length": "100" }); res.write("abc"); setTimeout(() => res.destroy(), 20); });
    expect(await thrown(api(cut).download("a", collect()))).toMatchObject({ code: "in-doubt" });
    closing.abort();
    expect(await thrown(api().download("a", collect()))).toMatchObject({ code: "not-sent" });
  });
});

describe("the token", () => {
  it("is in nothing that is answered or thrown", async () => {
    const secret = TOKEN.split(":")[1]!, everything = (value: unknown): string => {
      const seen = [inspect(value, { depth: null, showHidden: true }), JSON.stringify(value)];
      for (let one = value; one instanceof Error; one = one.cause) seen.push(one.message, String(one.stack), inspect(one, { depth: null, showHidden: true }));
      return seen.join("\n");
    };
    fake.keep("a", Buffer.from("x"));
    fake.on("sendMessage", () => ({ code: 400, description: `Bad Request: https://api.telegram.org/bot${TOKEN}/x` }));
    const fetches = [fake.fetch, await real(null), await real((req) => req.socket.destroy()), await real((_req, res) => res.end(`<a href="/bot${TOKEN}">`)), await real((_req, res) => { res.writeHead(404); res.end(TOKEN); })];
    const failures = ["no-name", "refused", "cut", "silent", "not-json", "redirect"] as const;
    const out: unknown[] = [];
    for (const failure of failures) {
      fake.fail(failure);
      out.push(await api().call("sendMessage", { chat_id: 5 }, { timeoutMs: 30 }));
      if (failure === "silent" || failure === "not-json") continue;
      fake.fail(failure);
      out.push(await thrown(api().download("a", collect())));
    }
    for (const fetch of fetches) out.push(await api(fetch).call("sendMessage", { chat_id: 5 }));
    for (const fetch of fetches.slice(1, 3)) out.push(await thrown(api(fetch).download("a", collect())));
    for (const one of out) expect(everything(one)).not.toContain(secret);
    expect(out.filter((one) => one instanceof Error)).toHaveLength(6);
    for (const one of out) if (one instanceof Error) {
      expect(one).toBeInstanceOf(TelegramCallError);
      expect([one.cause, Object.keys(one).sort()]).toEqual([undefined, ["code", "method", "name"]]);
    }
  });
});

describe("the fake", () => {
  it("fails the test over a method the connection may not call, and over another place", async () => {
    await api().call("setWebhook", { url: "x" });
    expect(() => fake.check()).toThrow("setWebhook");
    const other = createFakeTelegram({ token: TOKEN });
    await other.fetch("https://evil.test/", { maxRedirects: 0 }).catch(() => {});
    expect(() => other.check()).toThrow("elsewhere");
    const loose = createFakeTelegram({ token: TOKEN });
    await loose.fetch(`https://api.telegram.org/bot${TOKEN}/getMe`, {});
    expect(() => loose.check()).toThrow("redirect");
  });
});
