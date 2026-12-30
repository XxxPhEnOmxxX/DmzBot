// The fake Telegram, for a server under test that runs in another process: telegram-hooks.mjs puts the connection in that
// server's registry, over a `fetch` that comes here in place of api.telegram.org. The test holds the fake itself.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

import { createFakeTelegram, type FakeTelegram, type TelegramMethod } from "./fake-telegram.ts";

/** Where the server under test dies, by its own hand and with no goodbye: before Telegram has the request, or with its
 * answer at the door. */
export type Death = "before" | "after";

export interface TelegramServer {
  fake: FakeTelegram;
  /** What the server under test needs. */
  env: Record<string, string>;
  /** The server dies once, at the next request of this method that `when` is true of. Resolves as it does. */
  dies(at: Death, method: TelegramMethod, when: (asked: Record<string, unknown>, answered: unknown) => boolean): Promise<void>;
  close(): Promise<void>;
}

/** `groups`: the connection takes part in groups, which it does not as it ships. `readsAll`: the bot's privacy mode is
 * off. */
export async function startTelegram(token: string, { groups = false, readsAll = false }: { groups?: boolean; readsAll?: boolean } = {}): Promise<TelegramServer> {
  const fake = createFakeTelegram({ token, pollMs: 300, readsAll });
  let trap: { at: Death; method: string; when(asked: Record<string, unknown>, answered: unknown): boolean; sprung(): void } | null = null, dead = false;
  const server = createServer((req, res) => void (async () => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const body = Buffer.concat(parts), type = req.headers["content-type"], method = req.url!.split("/").at(-1), gone = new AbortController();
    res.on("close", () => gone.abort());
    const asked = type === "application/json" ? JSON.parse(body.toString("utf8")) as Record<string, unknown> : {};
    const springs = (at: Death, answered?: unknown) => {
      if (trap?.at !== at || trap.method !== method || !trap.when(asked, answered)) return false;
      const { sprung } = trap;
      [trap, dead] = [null, true];
      res.writeHead(200, { "x-test-die": "1" }).end();
      sprung();
      return true;
    };
    // What it still asks for in the moment it takes to die never arrives; the next server begins by asking who it is.
    if (method === "getMe") dead = false;
    if (dead) { res.destroy(); return; }
    if (springs("before")) return;
    const init = type?.startsWith("multipart/") ? { stream: { bytes: body.length, idleMs: 30_000, totalMs: 120_000, read: async function* () { yield new Uint8Array(body); } } } : { body: body.toString("utf8") };
    const answer = await fake.fetch(`https://api.telegram.org${req.url}`, { method: req.method, headers: type ? { "content-type": type } : {}, maxRedirects: 0, signal: gone.signal, ...init });
    const answered = Buffer.from(await answer.arrayBuffer());
    if (answer.headers.get("content-type") === "application/json" && springs("after", JSON.parse(answered.toString("utf8")).result)) return;
    res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/octet-stream" }).end(answered);
  })().catch(() => res.destroy()));
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const hooks = pathToFileURL(`${import.meta.dirname}/telegram-hooks.mjs`).href;
  return {
    fake,
    env: { NODE_OPTIONS: `--import=${hooks}`, DMZ_TEST_TELEGRAM: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ...(groups ? { DMZ_TEST_TELEGRAM_GROUPS: "1" } : {}) },
    dies: (at, method, when) => new Promise((sprung) => { trap = { at, method, when, sprung }; }),
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
