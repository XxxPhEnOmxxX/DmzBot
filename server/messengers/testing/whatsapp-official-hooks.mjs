// Loaded with --import by whatsapp-official-server.ts, with DMZ_TEST_WHATSAPP_OFFICIAL the address of its fake service: the
// registry of the server under test gets the connection, over a `fetch` that goes there. As it ships, the server has neither
// this nor any setting that changes where the connection goes. A process that is not the server loads it as a no-op.
import { registerHooks } from "node:module";

const address = process.env.DMZ_TEST_WHATSAPP_OFFICIAL;
if (address) {
  const target = new URL("../registry.ts", import.meta.url).href, made = "whatsappQr(WHATSAPP_GROUPS)])";
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== target) return result;
      const source = String(result.source);
      if (!source.includes(made)) throw new Error("whatsapp-official-hooks.mjs no longer knows how the registry is made.");
      return { ...result, source: `import { existsSync, readFileSync, rmSync } from "node:fs";
import { createWhatsAppOfficial } from "./drivers/whatsapp-official.ts";
${source.replace(made, "whatsappQr(WHATSAPP_GROUPS), dying(createWhatsAppOfficial({ fetch: testFetch }))])")}
/** Dies, with no goodbye, the first time the words of the file arrive: read and proven at the door, and written nowhere. */
function dying(driver: ReturnType<typeof createWhatsAppOfficial>) {
  return { ...driver, open: (context: Parameters<typeof driver.open>[0]) => driver.open({ ...context, async receive(message) {
    const file = process.env.DMZ_TEST_DIE_ON_RECEIVE!;
    if (message.is === "message" && existsSync(file) && message.text?.includes(readFileSync(file, "utf8"))) {
      rmSync(file);
      process.kill(process.pid, "SIGKILL");
      await new Promise(() => {});
    }
    await context.receive(message);
  } }) };
}
const ORIGINS = { "https://graph.facebook.com": "/graph", "https://lookaside.fbsbx.com": "/files" };
async function testFetch(input: string | URL | Request, init: Record<string, any> = {}): Promise<Response> {
  const { stream, maxRedirects, headers, ...rest } = init, url = new URL(String(input)), under = ORIGINS[url.origin as keyof typeof ORIGINS];
  if (!under || maxRedirects !== 0) throw new Error("The connection went elsewhere.");
  const parts: Uint8Array[] = [];
  if (stream) for await (const part of stream.read()) parts.push(part);
  const answer = await fetch(${JSON.stringify(address)} + under + url.pathname + url.search, { ...rest, headers, ...(stream ? { body: Buffer.concat(parts) } : {}) });
  if (answer.headers.get("x-test-die")) { process.kill(process.pid, "SIGKILL"); await new Promise(() => {}); }
  return answer;
}
` };
    },
  });
}
