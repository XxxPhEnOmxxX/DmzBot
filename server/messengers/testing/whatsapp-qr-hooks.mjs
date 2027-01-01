// Loaded with --import by whatsapp-qr-server.ts, with DMZ_TEST_WHATSAPP_QR saying where its fake WhatsApp is: the WhatsApp of
// the registry of the server under test has its thread turned there, with groups on only with DMZ_TEST_WHATSAPP_QR_GROUPS. As it ships, the server has neither this nor any
// setting that changes where the connection goes. A process that is not the server loads it as a no-op, since it never
// loads the registry.
import { registerHooks } from "node:module";

const turned = process.env.DMZ_TEST_WHATSAPP_QR;
if (turned) {
  const target = new URL("../registry.ts", import.meta.url).href, made = "whatsappQr(WHATSAPP_GROUPS)";
  const thread = new URL("./whatsapp-qr-test.worker.ts", import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== target) return result;
      const source = String(result.source);
      if (!source.includes(made)) throw new Error("whatsapp-qr-hooks.mjs no longer knows how the registry is made.");
      return { ...result, source: `${source.replace(made, "whatsappQr(WHATSAPP_GROUPS || process.env.DMZ_TEST_WHATSAPP_QR_GROUPS === '1', { speed: 100, thread: testThread() })")}
function testThread() {
  const { url, root, serial, files } = ${turned};
  return { file: new URL(${JSON.stringify(thread)}), data: { url, root: { publicKey: Uint8Array.from(Buffer.from(root, "base64")), serial }, files } };
}
` };
    },
  });
}
