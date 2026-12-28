// Loaded with --import by telegram-server.ts, with DMZ_TEST_TELEGRAM the address of its fake Telegram: the registry of the
// server under test gets the connection, over a `fetch` that goes there. As it ships, the server has neither this nor any
// setting that changes where the connection goes. A process that is not the server loads it as a no-op.
import { registerHooks } from "node:module";

const address = process.env.DMZ_TEST_TELEGRAM;
if (address) {
  const target = new URL("../registry.ts", import.meta.url).href, made = "createRegistry([simulated])";
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== target) return result;
      const source = String(result.source);
      if (!source.includes(made)) throw new Error("telegram-hooks.mjs no longer knows how the registry is made.");
      return { ...result, source: `import { createTelegram } from "./drivers/telegram.ts";
${source.replace(made, "createRegistry([simulated, createTelegram({ fetch: testFetch, groups: process.env.DMZ_TEST_TELEGRAM_GROUPS === '1' })])")}
async function testFetch(input: string | URL | Request, init: Record<string, any> = {}): Promise<Response> {
  const { stream, maxRedirects, headers, ...rest } = init, url = new URL(String(input));
  if (url.origin !== "https://api.telegram.org" || maxRedirects !== 0) throw new Error("The connection went elsewhere.");
  const parts: Uint8Array[] = [];
  if (stream) for await (const part of stream.read()) parts.push(part);
  const answer = await fetch(${JSON.stringify(address)} + url.pathname, { ...rest, headers, ...(stream ? { body: Buffer.concat(parts) } : {}) });
  if (answer.headers.get("x-test-die")) { process.kill(process.pid, "SIGKILL"); await new Promise(() => {}); }
  return answer;
}
` };
    },
  });
}
