// The fake of the official WhatsApp service, for a server under test that runs in another process: the hooks put the
// connection in that server's registry, over a `fetch` that comes here. The test holds the fake itself.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

import { createFakeWhatsAppOfficial, type FakeWhatsAppOfficial } from "./fake-whatsapp-official.ts";

export interface WhatsAppOfficialServer {
  fake: FakeWhatsAppOfficial;
  /** What the server under test needs. */
  env: Record<string, string>;
  /** The server under test dies once, with no goodbye, when the service has taken a message with this in it and before it
   * hears so. Resolves as it does. */
  diesOnSending(words: string): Promise<void>;
  close(): Promise<void>;
}

const ORIGINS = { graph: "https://graph.facebook.com", files: "https://lookaside.fbsbx.com" };

export async function startWhatsAppOfficial(given: { token: string; appSecret: string }): Promise<WhatsAppOfficialServer> {
  const fake = createFakeWhatsAppOfficial(given);
  let trap: { words: string; sprung(): void } | null = null;
  const server = createServer((req, res) => void (async () => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const body = Buffer.concat(parts), type = req.headers["content-type"], gone = new AbortController();
    res.on("close", () => gone.abort());
    const [, under, rest] = /^\/(graph|files)(\/.*)$/.exec(req.url!) ?? [];
    const headers = Object.fromEntries(["authorization", "content-type"].flatMap((name) => (req.headers[name] ? [[name, String(req.headers[name])]] : [])));
    const init = type?.startsWith("multipart/") ? { stream: { bytes: body.length, idleMs: 30_000, totalMs: 120_000, read: async function* () { yield new Uint8Array(body); } } } : body.length ? { body: body.toString("utf8") } : {};
    const answer = await fake.fetch(ORIGINS[under as keyof typeof ORIGINS] + rest, { method: req.method, headers, maxRedirects: 0, signal: gone.signal, ...init });
    if (trap && rest!.endsWith("/messages") && body.includes(trap.words)) {
      const { sprung } = trap;
      trap = null;
      res.writeHead(200, { "x-test-die": "1" }).end();
      sprung();
      return;
    }
    res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/octet-stream" }).end(Buffer.from(await answer.arrayBuffer()));
  })().catch(() => res.destroy()));
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return {
    fake,
    env: { NODE_OPTIONS: `--import=${pathToFileURL(`${import.meta.dirname}/whatsapp-official-hooks.mjs`).href}`, DMZ_TEST_WHATSAPP_OFFICIAL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` },
    diesOnSending: (words) => new Promise((sprung) => { trap = { words, sprung }; }),
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
